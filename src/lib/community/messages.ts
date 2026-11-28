/**
 * 交流层的服务端文案
 * ==================
 *
 * 页面文案写在使用它的组件里；**API 返回给浏览器的错误信息**没有组件可挂，
 * 但同样会显示给用户（前端 `out.error ?? t(...)` 优先展示后端 message），
 * 所以集中在这里。
 *
 * 三条纪律：
 *
 * 1. **纯函数不读 cookie。** `photos.ts` / `identity.ts` 这类库层只产出
 *    `{ key, vars }` 或收一个 `locale` 参数，翻译发生在 API 边界
 *    （`jsonError` / `requestLocale`）。库层能在非请求上下文里被调用，
 *    把 `cookies()` 塞进去等于给测试与脚本埋雷。
 * 2. **中文照抄原文。** 这一轮只把语言接进来，不改措辞 —— 改措辞会让
 *    「错误信息变了」和「翻译落地了」两件事混在一起，出问题不好二分。
 * 3. 动态值（偏移量、上限 MB、块类型）走 `{name}` 占位，复用 `interpolate`，
 *    不在这里自造格式化。
 */

import { cookies } from "next/headers";

import { copy, pickCopy } from "@/i18n/copy";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, type Locale } from "@/i18n/config";

export const MESSAGES = copy({
  zh: {
    /* ── 功能开关 / 身份 ── */
    notEnabled: "交流功能未启用。在 .env.local 里配置 HIKEER_INVITE_CODE 后重启服务即可开启。",
    inviteRequired: "请先用邀请码进入。",
    routeNotFound: "没有这条路线：{id}",

    /* ── 照片：入口检查 ── */
    photoEmpty: "空文件",
    photoTooLarge: "图片超过 {mb}MB 上限，请压缩后再传",
    photoHeicUnsupported:
      "不支持 HEIC。iPhone 请在「设置 → 相机 → 格式」选「兼容性最佳」，" +
      "或直接把照片截图后上传 —— 我们无法可靠地剥离 HEIC 里的位置信息，所以宁可拒收。",
    photoUnsupportedMime: "只支持 JPEG / PNG / WebP",
    photoParseFailed: "图片解析失败：{detail}",
    photoCorruptAfterStrip: "剥离元数据后图片结构损坏，已拒收",
    photoGrewAfterStrip: "内部错误：剥离后体积反而变大",

    /* ── 照片：JPEG 结构 ── */
    jpegBadMarker: "JPEG 结构异常：偏移 {offset} 处不是 marker",
    jpegMarkerEnded: "JPEG 在 marker 处意外结束",
    jpegLengthTruncated: "JPEG 段长度字段被截断",
    jpegBadLength: "JPEG 段长度非法（{len}）",
    jpegSegmentPastEof: "JPEG 段超出文件末尾",
    jpegNoSos: "JPEG 缺少图像数据段（SOS）",

    /* ── 照片：PNG / WebP 结构 ── */
    pngChunkPastEof: 'PNG 块 "{type}" 长度超出文件',
    pngNoIhdr: "PNG 缺少 IHDR",
    webpChunkPastEof: 'WebP 块 "{fourcc}" 长度超出文件',
    webpNoChunks: "WebP 没有任何有效块",

    /* ── 页面级 API 路由（join / reports / comments） ── */
    badRequest: "请求格式不对。",
    badRequestMultipart: "请求格式不对，应为 multipart/form-data。",
    nicknameInvalid: "昵称不能为空，最多 24 个字，且不能含控制字符。",
    inviteInvalid: "邀请码不对。",
    invalidInput: "填写有误。",
    dailyReportLimit: "一天最多发 {n} 条实测，请明天再来。",
    tooManyPhotos: "一条实测最多 {n} 张照片。",
    photoRejected: "{name}：{reason}",
    photoFallbackName: "照片",
    reportNotFound: "没有这条实测。",
    reportForbidden: "没有这条实测的访问权限。",
    commentBlocked:
      "这条回复被拦下了（{hits}）。" +
      "受管控或禁入的线路上，组织活动、留联系方式这类内容不能发 —— 换个说法再试。",

    /* ── 表单校验（zod message 用 key，API 边界再翻） ── */
    validateDate: "日期必须是合法的 YYYY-MM-DD",
    validateNicknameRequired: "请填一个昵称",
    validateNicknameTooLong: "昵称最多 {max} 个字",
    validateNicknameControl: "昵称里不能有控制字符或零宽字符",
    validateEndBeforeStart: "结束日期不能早于出发日期",
    validateEndInFuture: "实测只记录已经走完的行程 —— 结束日期不能在将来",
  },
  en: {
    /* ── feature flag / identity ── */
    notEnabled:
      "Community features are off. Set HIKEER_INVITE_CODE in .env.local and restart the server to turn them on.",
    inviteRequired: "Enter with an invite code first.",
    routeNotFound: "No such route: {id}",

    /* ── photos: entry checks ── */
    photoEmpty: "Empty file",
    photoTooLarge: "The image is over the {mb}MB limit — compress it and try again",
    photoHeicUnsupported:
      "HEIC is not supported. On an iPhone, set Settings → Camera → Formats to “Most Compatible”, " +
      "or take a screenshot and upload that instead — we cannot reliably strip location data from HEIC, so we reject it.",
    photoUnsupportedMime: "Only JPEG / PNG / WebP are supported",
    photoParseFailed: "Could not parse the image: {detail}",
    photoCorruptAfterStrip: "The image was corrupted after stripping metadata, so it was rejected",
    photoGrewAfterStrip: "Internal error: the file grew after stripping metadata",

    /* ── photos: JPEG structure ── */
    jpegBadMarker: "Malformed JPEG: expected a marker at offset {offset}",
    jpegMarkerEnded: "JPEG ended unexpectedly at a marker",
    jpegLengthTruncated: "JPEG segment length field is truncated",
    jpegBadLength: "Invalid JPEG segment length ({len})",
    jpegSegmentPastEof: "JPEG segment runs past the end of the file",
    jpegNoSos: "JPEG is missing its image data (SOS)",

    /* ── photos: PNG / WebP structure ── */
    pngChunkPastEof: 'PNG chunk "{type}" runs past the end of the file',
    pngNoIhdr: "PNG is missing IHDR",
    webpChunkPastEof: 'WebP chunk "{fourcc}" runs past the end of the file',
    webpNoChunks: "WebP has no valid chunks",

    /* ── page-level API routes (join / reports / comments) ── */
    badRequest: "Malformed request.",
    badRequestMultipart: "Malformed request: expected multipart/form-data.",
    nicknameInvalid: "A nickname is required — up to 24 characters, no control characters.",
    inviteInvalid: "That invite code is not valid.",
    invalidInput: "Please check the fields you filled in.",
    dailyReportLimit: "At most {n} field reports per day — please come back tomorrow.",
    tooManyPhotos: "A field report can include at most {n} photos.",
    photoRejected: "{name}: {reason}",
    photoFallbackName: "Photo",
    reportNotFound: "No such field report.",
    reportForbidden: "You do not have access to this field report.",
    commentBlocked:
      "This reply was blocked ({hits}). " +
      "On managed or closed routes we do not allow organising trips or posting contact details — please rephrase.",

    /* ── form validation (zod messages are keys, translated at the API boundary) ── */
    validateDate: "The date must be a valid YYYY-MM-DD",
    validateNicknameRequired: "Please enter a nickname",
    validateNicknameTooLong: "A nickname can be at most {max} characters",
    validateNicknameControl: "The nickname cannot contain control or zero-width characters",
    validateEndBeforeStart: "The end date cannot be earlier than the start date",
    validateEndInFuture: "Field reports record completed trips — the end date cannot be in the future",
  },
});

/** 一条待翻译的服务端错误：key + 占位符值。库层产出它，API 边界再翻。 */
export type MessageSpec = {
  key: keyof typeof MESSAGES.zh;
  vars?: Record<string, string | number>;
};

/** 按语言取一条文案。缺键时退回 key 名（与 `pickCopy` 一致，避免静默出中文）。 */
export function message(
  locale: Locale,
  key: keyof typeof MESSAGES.zh,
  vars?: Record<string, string | number>,
): string {
  return pickCopy(locale, MESSAGES)(key, vars);
}

/**
 * zod 的校验消息只存 key（schema.ts 里不读 locale），到这里翻成一句话。
 * 不是已知 key 的原样返回 —— 第三方/自定义 refine 的 message 直接透传。
 */
export function validationMessage(locale: Locale, raw: string | undefined): string {
  if (!raw) return message(locale, "invalidInput");
  const known = Object.prototype.hasOwnProperty.call(MESSAGES.zh, raw);
  return known ? message(locale, raw as keyof typeof MESSAGES.zh) : raw;
}

/** 纯函数没拿到 locale 时用这个翻一条 `MessageSpec`。 */
export function messageFor(locale: Locale, spec: MessageSpec): string {
  return message(locale, spec.key, spec.vars);
}

/**
 * 当前请求的语言：读 middleware 种下的 `hikeer_locale` cookie。
 *
 * 缺失或非法一律回退默认语言（中文）—— 与页面侧 `pageLocale` 的兜底一致。
 * 只在服务端请求上下文里调用（`cookies()` 依赖请求作用域）。
 */
export async function requestLocale(): Promise<Locale> {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : DEFAULT_LOCALE;
}
