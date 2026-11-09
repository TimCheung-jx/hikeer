/**
 * 读取实测照片
 * ============
 *
 * ⚠ **照片不放在 `public/` 下。**
 *
 * 这是"仅自己可见"能不能当真的关键：`public/` 里的文件由静态服务直接返回，
 * 任何拿到 URL 的人都能取 —— 而 URL 是可以枚举的。
 * 所以文件落在 `data/uploads/`，一律经由这个路由做鉴权后再读。
 *
 * 鉴权判定复用 `canView` + `effectivePhotoVisibility`，
 * **不在这里另写一套规则** —— 否则又会出现"界面上看不见、接口能拿到"的经典漏洞。
 */

import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";

import { getRouteById } from "@/lib/db";
import { getPhoto, UPLOADS_DIR } from "@/lib/community/db";
import { currentAuthor } from "@/lib/community/identity";
import { canView, effectivePhotoVisibility } from "@/lib/community/policy";
import { VisibilitySchema, ContentStatusSchema } from "@/lib/community/schema";

export const dynamic = "force-dynamic";

/** 落盘文件名由 sha256 + 扩展名生成，形如 `ab12….jpg`。 */
const FILE_PATTERN = /^[a-f0-9]{64}\.(jpg|png|webp)$/;

const NOT_FOUND = () => new NextResponse("Not found", { status: 404 });

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const info = getPhoto(id);
  if (!info) return NOT_FOUND();

  /*
    取路线准入状态来推照片档位。路线可能是别处删掉/改名的，
    取不到就按"未核实"处理 —— 那是 policyFor(null) 的最严一档。
  */
  const route = getRouteById(info.routeId);
  const permitStatus = route?.permit.status ?? null;
  const photoVisibility = effectivePhotoVisibility(
    VisibilitySchema.parse(info.reportVisibility),
    permitStatus,
  );

  const author = await currentAuthor();
  const viewerId = author?.id ?? null;
  const status = ContentStatusSchema.parse(info.reportStatus);

  if (!canView(photoVisibility, { authorId: info.authorId }, viewerId, status)) {
    // 刻意返回 404 而不是 403：403 等于确认"这里有一张你看不到的图"
    return NOT_FOUND();
  }

  // 文件名来自库，但仍按白名单校验后才拼路径 —— 纵深防御，不省这一步
  if (!FILE_PATTERN.test(info.file)) return NOT_FOUND();

  let buf: Buffer;
  try {
    // turbopackIgnore：UPLOADS_DIR 含 process.env 回退，不标记会把整个项目打进产物
    buf = fs.readFileSync(path.join(/* turbopackIgnore: true */ UPLOADS_DIR, info.file));
  } catch {
    return NOT_FOUND();
  }

  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": info.mime,
      "Content-Length": String(buf.length),
      // 私有缓存：公开图也走这条，避免中间代理留下副本
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
