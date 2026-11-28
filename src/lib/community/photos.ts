/**
 * 照片元数据剥离
 * ==============
 *
 * 唯一目的：**保证上传的图里不残留 GPS。**
 *
 * 为什么这件事在这个产品里比在别处严重（docs/PRD-community.md §5）：
 * 库里有 3 条「禁止进入」、9 条「行政管控」。手机照片默认写入拍摄点坐标，
 * 一张公开的禁入线照片 = 发布者本人于某日身处该区域的**带坐标证据**。
 * 白马雪山 2026-01 全面禁入、2026-03 巡护执法；七藏沟 2026 端午已有 3 人被处罚。
 *
 * ── 为什么不用 sharp / jimp ──
 *
 * 与 `node:sqlite` 同样的理由：**零原生依赖、零编译**（docs/PRD.md §4.1）。
 * 而且这里要做的事比"重编码"窄得多 —— 元数据全都装在**可独立删除的容器段**里：
 *
 *   JPEG  APP1(Exif/XMP) · APP2(FlashPix) · APP13(Photoshop IRB) · COM
 *   PNG   eXIf · tEXt · iTXt · zTXt
 *   WebP  EXIF · XMP  RIFF chunk
 *
 * 这些段删掉不影响任何像素。所以是**逐段跳过**，不是解码重编码：
 * 不引入依赖、不损失画质、不会因为重编码库的 bug 改坏用户的照片。
 *
 * ── 这个方案的边界（必须说清楚，不能假装它是全的）──
 *
 * 它删的是**元数据容器**，不是像素。理论上像素级隐写仍可携带信息。
 * 但那条路径需要攻击者主动构造，和"手机默认写入 GPS"是量级完全不同的威胁 ——
 * 后者是每个普通用户都会无意中招的，前者不是。
 * 要连隐写一起解决，必须真解码重编码，那需要引入图像库（见 docs/PRD-community.md §9 待办）。
 *
 * ── 失败一律拒收 ──
 *
 * 解析不出来就拒收，**绝不"原样放行"**。宁可让用户换一张图，
 * 也不能让一张结构不明的图带着未知的元数据进库。
 */

import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";

import { message, messageFor, type MessageSpec } from "./messages";
import { PHOTO_EXT, type PhotoMime } from "./schema";

export type StripResult =
  | { ok: true; buf: Buffer; mime: PhotoMime; removed: string[] }
  | { ok: false; reason: string };

/* ────────────────────────  类型嗅探  ──────────────────────── */

/**
 * 从**字节**判断真实类型，不看客户端声明的 Content-Type。
 * 客户端的 type 是可以随便写的，只信它等于没做校验。
 */
export function sniffMime(buf: Buffer): PhotoMime | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    buf.length >= 12 &&
    buf.toString("latin1", 0, 4) === "RIFF" &&
    buf.toString("latin1", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

/** HEIC/HEIF（iPhone 默认格式）—— 明确识别出来，好给一句人话的报错。 */
export function isHeic(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  if (buf.toString("latin1", 4, 8) !== "ftyp") return false;
  const brand = buf.toString("latin1", 8, 12);
  return ["heic", "heix", "hevc", "hevx", "mif1", "msf1", "heim", "heis"].includes(brand);
}

/* ────────────────────────  JPEG  ──────────────────────── */

/**
 * 遍历 JPEG 的 marker 段，跳过元数据段。
 *
 * 保留 APP0(JFIF) 与 APP14(Adobe)：前者是文件标识，后者记录色彩变换
 * （YCCK/CMYK 的图丢了它会解错色），两者都不含 GPS。
 * 其余 APP1..APP13、APP15 与 COM 全部丢弃。
 */
function stripJpeg(buf: Buffer): { buf: Buffer; removed: string[] } | { error: MessageSpec } {
  const out: Buffer[] = [buf.subarray(0, 2)];
  const removed: string[] = [];
  let i = 2;

  // EOI 之后（有些相机追加缩略图或第二个图）一律丢弃。
  while (i < buf.length) {
    if (buf[i] !== 0xff) return { error: { key: "jpegBadMarker", vars: { offset: i } } };

    // 允许 0xFF 填充字节
    let j = i;
    while (j < buf.length && buf[j] === 0xff) j++;
    if (j >= buf.length) return { error: { key: "jpegMarkerEnded" } };
    const marker = buf[j];

    // 独立 marker，没有长度字段（TEM / RSTn）
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(buf.subarray(i, j + 1));
      i = j + 1;
      continue;
    }

    // EOI：到此为止，后面可能是被追加的数据 —— 不要
    if (marker === 0xd9) {
      out.push(buf.subarray(i, j + 1));
      i = j + 1;
      break;
    }

    // SOS：后面全是熵编码数据，整段原样复制
    if (marker === 0xda) {
      out.push(buf.subarray(i));
      i = buf.length;
      break;
    }

    if (j + 3 > buf.length) return { error: { key: "jpegLengthTruncated" } };
    const len = buf.readUInt16BE(j + 1);
    if (len < 2) return { error: { key: "jpegBadLength", vars: { len } } };
    const segEnd = j + 1 + len;
    if (segEnd > buf.length) return { error: { key: "jpegSegmentPastEof" } };

    const isApp = marker >= 0xe0 && marker <= 0xef;
    const drop = (isApp && marker !== 0xe0 && marker !== 0xee) || marker === 0xfe;
    if (drop) {
      removed.push(isApp ? `APP${marker - 0xe0}` : "COM");
    } else {
      out.push(buf.subarray(i, segEnd));
    }
    i = segEnd;
  }

  // 必须见到 SOS，否则不是一张可解码的图
  if (!out.some((b) => b.length > 1 && b[0] === 0xff && b[1] === 0xda)) {
    return { error: { key: "jpegNoSos" } };
  }
  return { buf: Buffer.concat(out), removed };
}

/* ────────────────────────  PNG  ──────────────────────── */

/** 只丢辅助块（首字母小写 = ancillary），关键块一个都不动。 */
const PNG_DROP = new Set(["eXIf", "tEXt", "iTXt", "zTXt"]);

function stripPng(buf: Buffer): { buf: Buffer; removed: string[] } | { error: MessageSpec } {
  const out: Buffer[] = [buf.subarray(0, 8)];
  const removed: string[] = [];
  let i = 8;
  let sawIhdr = false;

  while (i + 8 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString("latin1", i + 4, i + 8);
    const total = 12 + len;
    // 长度字段是攻击面：一个 0xFFFFFFFF 就能让分配炸掉
    if (len > buf.length || i + total > buf.length) {
      return { error: { key: "pngChunkPastEof", vars: { type } } };
    }
    if (type === "IHDR") sawIhdr = true;

    if (PNG_DROP.has(type)) {
      removed.push(type);
    } else {
      out.push(buf.subarray(i, i + total));
    }
    i += total;
    if (type === "IEND") break;
  }

  if (!sawIhdr) return { error: { key: "pngNoIhdr" } };
  return { buf: Buffer.concat(out), removed };
}

/* ────────────────────────  WebP  ──────────────────────── */

function stripWebp(buf: Buffer): { buf: Buffer; removed: string[] } | { error: MessageSpec } {
  const chunks: Buffer[] = [];
  const removed: string[] = [];
  let i = 12;

  while (i + 8 <= buf.length) {
    const fourcc = buf.toString("latin1", i, i + 4);
    const size = buf.readUInt32LE(i + 4);
    const end = i + 8 + size;
    if (end > buf.length) return { error: { key: "webpChunkPastEof", vars: { fourcc } } };

    if (fourcc === "EXIF" || fourcc === "XMP ") {
      removed.push(fourcc.trim());
    } else {
      chunks.push(buf.subarray(i, end));
    }
    // RIFF 块按偶数字节对齐
    i = end + (size % 2);
  }

  if (chunks.length === 0) return { error: { key: "webpNoChunks" } };

  // RIFF 头部的长度字段必须跟着改，否则文件损坏
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(body.length + 4, 4);
  head.write("WEBP", 8, "latin1");
  return { buf: Buffer.concat([head, body]), removed };
}

/* ────────────────────────  对外入口  ──────────────────────── */

export interface StripOptions {
  /** 单张体积上限，超了直接拒收 */
  maxBytes: number;
}

export function stripMetadata(
  buf: Buffer,
  opts: StripOptions,
  locale: Locale = DEFAULT_LOCALE,
): StripResult {
  if (buf.length === 0) return { ok: false, reason: message(locale, "photoEmpty") };
  if (buf.length > opts.maxBytes) {
    const mb = (opts.maxBytes / 1024 / 1024).toFixed(0);
    return { ok: false, reason: message(locale, "photoTooLarge", { mb }) };
  }

  if (isHeic(buf)) {
    return {
      ok: false,
      reason: message(locale, "photoHeicUnsupported"),
    };
  }

  const mime = sniffMime(buf);
  if (!mime) return { ok: false, reason: message(locale, "photoUnsupportedMime") };

  // 确认没丢掉图像本身：剥离后重新嗅探一次，类型必须不变
  const result =
    mime === "image/jpeg" ? stripJpeg(buf) : mime === "image/png" ? stripPng(buf) : stripWebp(buf);

  if ("error" in result) {
    return {
      ok: false,
      reason: message(locale, "photoParseFailed", { detail: messageFor(locale, result.error) }),
    };
  }

  const again = sniffMime(result.buf);
  if (again !== mime) {
    return { ok: false, reason: message(locale, "photoCorruptAfterStrip") };
  }
  // 剥离只会变小，变大说明解析逻辑有问题
  if (result.buf.length > buf.length) {
    return { ok: false, reason: message(locale, "photoGrewAfterStrip") };
  }

  return { ok: true, buf: result.buf, mime, removed: result.removed };
}

/**
 * 这个 MIME 该用哪个扩展名落盘。
 *
 * 扩展名**只从这个映射来**，绝不取用户提供的文件名 ——
 * 那是最经典的路径穿越入口。
 */
export function extFor(mime: PhotoMime): string {
  return PHOTO_EXT[mime];
}
