/**
 * 冒烟测试（真浏览器）
 * ====================
 *
 * ── 为什么需要它 ──
 *
 * `scripts/test.ts` 那 75 个测试全是数据与逻辑测试，**碰不到浏览器**。
 * 而实际踩到的两个 bug 都只存在于浏览器里：
 *
 *   1. Leaflet 的 map 生命周期 —— 从卡片列表跳进工作台时，
 *      15 张地图同时卸载，其中一张抛 "Map container is being reused"。
 *      这个 bug 的根因我第一遍判断错了，靠压力测试才逼出来。
 *   2. SVG 浮点精度导致 hydration 失败 —— 服务端和客户端算出的
 *      double 最后几位不同，React 判定不匹配并整棵子树重绘。
 *
 * 两个都是**流程级**的问题：我逐个页面访问都正常，只有走完整跳转才暴露。
 * 所以这个文件测的不是"页面能不能打开"，而是**页面之间能不能连起来**。
 *
 * ── 它刻意不做什么 ──
 *
 * 不做视觉回归、不测具体文案、不测样式。那些东西改一次就要重写一遍，
 * 维护成本高过收益。这里只断言三件事：
 *
 *   ① 关键流程能走通（列表 → 工作台 → 返回）
 *   ② 页面真的渲染出了核心内容（地图、剖面、七个区块）
 *   ③ **整个过程中控制台零错误** ← 这一条抓上面两个 bug 都够用
 *
 * 运行：pnpm test:e2e
 */

import { spawn, type ChildProcess } from "node:child_process";
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { chromium, type Browser, type ConsoleMessage, type Page } from "playwright";

const PORT = Number(process.env.E2E_PORT ?? 4399);
const BASE = `http://localhost:${PORT}`;

let server: ChildProcess | null = null;
let browser: Browser | null = null;

/** 控制台错误收集器。整个流程共用一个实例，最后一个测试统一断言 */
const consoleErrors: string[] = [];
/** 浏览器无法启动（比如没装 chromium）时跳过，而不是让整个测试挂掉 */
let skipReason: string | null = null;

function attachErrorCollector(page: Page): void {
  page.on("console", (msg: ConsoleMessage) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    // 开发模式下 Next 会为缺 favicon 之类的东西报 404，那是噪音
    if (/favicon|_next\/static.*404/i.test(text)) return;
    /*
     * 机器断网造成的传输层错误，与应用无关。
     *
     * 实测这台机器的网络不稳（GitHub 推送连失败三次），跑测试时浏览器会随
     * Wi-Fi 抖动报 ERR_NETWORK_CHANGED，把"全部路线页零控制台错误"整条打红 ——
     * 而应用本身是干净的（单独复测三条路线 0 错误）。
     *
     * 只放行**明确表示本机失去连接**的几类。ERR_CONNECTION_REFUSED、
     * ERR_NAME_NOT_RESOLVED 之类不放行 —— 那些可能是真的配置错了
     * （比如 dev server 没起来、allowedDevOrigins 漏配）。
     *
     * ERR_CONNECTION_CLOSED / RESET / EMPTY_RESPONSE 是「对端把连接掐了」，
     * 同样属于传输层：应用抛错会表现为 500 响应或 PAGEERROR，不会是这几类。
     * 2026-11-21 补 —— 那天网络抖动，10/13 通过、3 条全红在这类错误上，
     * 而构建干净、26 条路线单独复测 0 错误，纯属把应用的健康度和 Wi-Fi 混为一谈。
     */
    if (
      /net::ERR_(NETWORK_CHANGED|INTERNET_DISCONNECTED|CONNECTION_CLOSED|CONNECTION_RESET|EMPTY_RESPONSE)/.test(
        text,
      )
    ) {
      return;
    }
    consoleErrors.push(text.slice(0, 300));
  });
  page.on("pageerror", (err) => {
    consoleErrors.push(`PAGEERROR: ${String(err).slice(0, 300)}`);
  });
}

async function waitForServer(timeoutMs = 90_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(BASE, { signal: AbortSignal.timeout(3000) });
      if (res.ok) return;
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 700));
  }
  throw new Error(`开发服务器在 ${timeoutMs / 1000}s 内没起来（端口 ${PORT}）`);
}

before(async () => {
  /*
   * 用独立端口起一个服务器，避免撞上开发者正在用的 4321。
   * 用 dev 而不是 build+start：冒烟测试要快，而且 hydration 那类问题
   * 恰恰在严格模式下更容易暴露。
   */
  server = spawn("pnpm", ["dev", "--hostname", "localhost", "--port", String(PORT)], {
    cwd: process.cwd(),
    stdio: "ignore",
    detached: true,
    env: {
      ...process.env,
      /*
       * 用独立的构建目录。
       * 否则开发者的 dev server 占着 `.next` 时，这里会**两个进程抢同一个目录**，
       * 表现为所有测试一起失败 —— 看着像应用坏了，其实是环境冲突。
       */
      NEXT_DIST_DIR: ".next-e2e",
    },
  });

  try {
    await waitForServer();
  } catch (e) {
    server.kill();
    throw e;
  }

  try {
    browser = await chromium.launch();
  } catch (e) {
    skipReason = `浏览器无法启动（${(e as Error).message.split("\n")[0]}）—— 先运行 npx playwright install chromium`;
  }
});

after(async () => {
  await browser?.close();
  if (server?.pid) {
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {
      server.kill();
    }
  }
});

describe("冒烟：流程能连起来，且控制台干净", () => {
  /*
   * 首页单独一条。
   *
   * 之前这套测试**从来没访问过 `/`** —— 只测了 `/?browse=1` 和工作台，
   * 而首页是访问量最大的页面。山景头图、页脚、hero 全都没有保护。
   */
  test("检索：地区、手机折叠和重置筛选", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN", viewport: { width: 390, height: 844 } });
    try {
      await page.goto(`${BASE}/?q=华南&start=2027-01-09&span=4&compare=maclehose-trail`);
      const regions = page.getByRole("navigation", { name: "地区" });
      assert.match(await regions.locator('[aria-pressed="true"]').innerText({ timeout: 5000 }), /华南\s*2/);
      assert.equal(await regions.getByText("欧洲").isVisible(), false);
      await regions.getByRole("button", { name: /更多地区/ }).click();
      assert.ok(await regions.getByText("欧洲").isVisible());
      assert.ok(await page.getByText("手续与预约", { exact: false }).first().isVisible());
      await page.getByText("重置筛选").click();
      await page.waitForURL(url => !url.searchParams.has("q") && !url.searchParams.has("region"));
      const sp = new URL(page.url()).searchParams;
      assert.equal(sp.get("start"), "2027-01-09");
      assert.equal(sp.get("span"), "4");
      assert.equal(sp.get("compare"), "maclehose-trail");
      assert.equal(sp.get("browse"), "1");
    } finally {
      await page.close();
    }
  });

  test("检索：月份面板在中英文窄屏内完整显示", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN" });
    try {
      for (const path of ["/?q=华南", "/en?q=South%20China"]) {
        await page.goto(`${BASE}${path}`);
        await page.locator("details details summary").last().click();
        for (const width of [320, 390, 640, 768, 1024]) {
          await page.setViewportSize({ width, height: 844 });
          const box = await page.locator("details details[open] summary + div").boundingBox();
          assert.ok(box && box.x >= 0 && box.x + box.width <= width, `${path} @ ${width}`);
        }
      }
    } finally {
      await page.close();
    }
  });

  test("检索：多选翻页、对比返回、全年规划及旧链接", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN" });
    try {
      await page.goto(`${BASE}/?browse=1&days=short&days=mid&compare=maclehose-trail&compare=lantau-trail`);
      await page.locator('a[href*="page=2"]').first().click({ timeout: 5000 });
      await page.waitForURL(/page=2/);
      assert.deepEqual(new URL(page.url()).searchParams.getAll("days"), ["short", "mid"]);
      await page.locator('a[href^="/compare?"]').first().click();
      await page.waitForURL(/\/compare\?/);
      await page.locator('a[href^="/?"][href*="page=2"]').first().click({ timeout: 5000 });
      await page.waitForURL(url => url.pathname === "/" && url.searchParams.get("page") === "2");
      const back = new URL(page.url()).searchParams;
      assert.deepEqual(back.getAll("days"), ["short", "mid"]);
      assert.deepEqual(back.getAll("compare"), ["maclehose-trail", "lantau-trail"]);
      await page.goto(`${BASE}/plan`);
      const planned = page.locator('a[href^="/route/"]').first();
      const target = await planned.getAttribute("href", { timeout: 5000 });
      await planned.click();
      await page.waitForURL(url => url.pathname === target);
      await page.goto(`${BASE}/?open=maclehose-trail&start=2027-01-09&span=4`);
      assert.equal(new URL(page.url()).pathname, "/route/maclehose-trail");
      assert.equal(new URL(page.url()).searchParams.get("span"), "4");
    } finally {
      await page.close();
    }
  });

  test("路线详情：营地用水保留处理条件", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN", viewport: { width: 390, height: 844 } });
    try {
      await page.goto(`${BASE}/route/abel-tasman-coast-track`);
      assert.match(await page.locator("#sec-days").innerText(), /雨水罐与溪流（需煮沸）/);
    } finally {
      await page.close();
    }
  });

  test("路线详情：手机首屏、地图、补给和跨年改期", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN", viewport: { width: 390, height: 844 } });
    attachErrorCollector(page);
    const tilePaths: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (/tile\.(opentopomap|openstreetmap)\.org$/.test(url.hostname) || url.pathname.includes("/MapServer/tile/")) {
        tilePaths.push(url.pathname);
      }
    });
    try {
      await page.goto(`${BASE}/route/maclehose-trail?start=2027-01-09&span=4`);
      const notice = page.locator("#route-notice");
      assert.match(await notice.innerText({ timeout: 4000 }), /M021/);
      const box = await notice.boundingBox();
      assert.ok(box && box.y + box.height < 770);
      assert.match(await page.locator("#sec-days").innerText(), /日均 25 km/);
      assert.equal(await page.locator(".leaflet-container").count(), 0);
      await page.getByText("展开全部 10 段").click();
      await page.getByRole("button", { name: /田夫仔.*屯门/ }).click();
      assert.match(await page.locator("#sec-days").innerText(), /高亮范围/);
      await page.getByRole("button", { name: "路线与海拔" }).click();
      await page.locator("dialog .leaflet-container").waitFor({ timeout: 6000 });
      const label = page.locator("dialog svg[aria-label] text").filter({ hasText: /^\d{3,}$/ }).first();
      await label.waitFor();
      await page.waitForFunction(() => {
        const svg = document.querySelector<SVGSVGElement>("dialog svg[aria-label]");
        return svg && svg.viewBox.baseVal.width < 390;
      }, undefined, { timeout: 4000 });
      assert.ok(tilePaths.length > 0, "地图应请求底图");
      assert.deepEqual(tilePaths.filter(path => /\/\d+\.\d+\//.test(path)), [], "瓦片层级必须为整数");
      assert.ok((await label.boundingBox())!.width > 12, "手机海拔刻度太窄");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "补给与下撤" }).click();
      assert.match(await page.locator("#sec-supply").innerText(), /饮水|水源/);
      await page.locator("#edit-trip").click();
      await page.fill('input[name="start"]', "2027-12-30");
      await page.fill('input[name="span"]', "5");
      await page.locator('form:has(input[name="start"]) button[type="submit"]').click();
      await page.waitForURL(/span=5/);
      assert.match(await page.locator("#edit-trip").innerText(), /2028\.01\.03/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    } finally {
      await page.close();
    }
  });

  test("出发判定：详情、改期、打印与对比保留同一行程", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN" });
    const query = "start=2026-11-28&span=3";
    const path = "/route/siguniang-dafeng";
    try {
      await page.goto(`${BASE}${path}?${query}`);
      assert.match(await page.locator("#sec-verdict").innerText(), /需手续/);
      const form = page.locator('form:has(input[name="start"])');
      assert.match(await page.locator("#edit-trip").innerText(), /3 天/);
      await page.getByRole("button", { name: "行程与导出" }).click();
      await page.locator('a[href^="/print/"]').click();
      await page.waitForURL(/\/print\//);
      assert.equal(new URL(page.url()).searchParams.get("span"), "3");
      assert.match(await page.locator("body").innerText(), /2026\.11\.28 – 2026\.11\.30 · 共 3 天/);
      assert.equal(await page.locator('a[href^="/route/"]').first().getAttribute("href"), `${path}?${query}`);

      await page.goto(`${BASE}${path}?${query}`);
      await page.locator("#edit-trip").click();
      await form.locator('input[name="start"]').fill("2026-11-29");
      await form.locator('button[type="submit"]').click();
      await page.waitForURL(/start=2026-11-29/);
      assert.equal(new URL(page.url()).searchParams.get("span"), "3");
      assert.match(await page.locator("#sec-verdict").innerText(), /不可进入/);
      await page.getByRole("button", { name: "行程与导出" }).click();
      assert.equal(await page.locator('a[href*="/gpx"]').count(), 0);

      await page.goto(`${BASE}/?browse=1&region=华南&compare=maclehose-trail&compare=siguniang-dafeng&start=2026-12-28&span=3`);
      await page.locator('a[href^="/compare?"]').first().click();
      await page.waitForURL(/\/compare\?/);
      assert.match(await page.locator("tbody tr").first().innerText(), /不可进入/);
      assert.equal(await page.locator(`a[href^="${path}"]`).first().getAttribute("href"), `${path}?start=2026-12-28&span=3`);
    } finally {
      await page.close();
    }
  });

  test("出发判定：移动端停用雨崩旧路书，打印保留核实提示和行程天数", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN", viewport: { width: 390, height: 844 } });
    try {
      await page.goto(`${BASE}/route/yubeng`);
      assert.match(await page.locator("#sec-verdict").innerText(), /冰湖禁入支线/);
      await page.getByRole("button", { name: "行程与导出" }).click();
      assert.equal(await page.locator('a[href*="/gpx"]').count(), 0);
      assert.equal(await page.locator("#sec-season, #sec-stats, #sec-days, #sec-weather").count(), 0);
      await page.goto(`${BASE}/print/yubeng`);
      assert.match(await page.locator("body").innerText(), /原行程含冰湖禁入支线/);
      await page.goto(`${BASE}/print/west-highland-way?start=2027-02-19&span=5`);
      assert.match(await page.locator("body").innerText(), /5 天中有 4 天待核实/);
      await page.goto(`${BASE}/print/maclehose-trail?start=2027-01-09&span=4`);
      const text = await page.locator("body").innerText();
      assert.match(text, /2027\.01\.09 – 2027\.01\.12 · 共 4 天/);
      assert.match(text, /轨迹来自官方开放地理数据/);
    } finally {
      await page.close();
    }
  });

  test("直接访问英文详情时，GPX 跟随页面语言并保留行程", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "en-US" });
    try {
      await page.goto(`${BASE}/en/route/maclehose-trail?start=2027-01-09&span=4`);
      await page.getByRole("button", { name: "Trip & export" }).first().click();
      const href = await page.locator('a[href*="/gpx"]').getAttribute("href");
      assert.ok(href);
      const url = new URL(href, BASE);
      assert.equal(url.searchParams.get("start"), "2027-01-09");
      assert.equal(url.searchParams.get("span"), "4");
      const response = await page.request.get(url.href);
      assert.equal(response.status(), 200);
      assert.match(await response.text(), /<name>MacLehose Trail<\/name>/);
    } finally {
      await page.close();
    }
  });

  test("出发判定：停用行程和禁行日期不能通过下载地址导出", async (t) => {
    if (skipReason) return t.skip(skipReason);
    for (const path of ["yubeng/gpx", "wusun-gudao/gpx", "siguniang-dafeng/gpx", "grand-canyon-rim-to-rim/gpx", "siguniang-dafeng/gpx?start=2026-11-28&span=4"]) {
      const response = await fetch(`${BASE}/api/routes/${path}`);
      assert.equal(response.status, 403, path);
      assert.doesNotMatch(await response.text(), /<gpx|<wpt|<trk/);
    }
    for (const query of ["start=2027-02-29", "start=2026-11-28&span=3x", "start=2026-12-01&start=2026-11-01"]) {
      const invalid = await fetch(`${BASE}/api/routes/siguniang-dafeng/gpx?${query}`);
      assert.equal(invalid.status, 400);
    }
    const ok = await fetch(`${BASE}/api/routes/siguniang-dafeng/gpx?start=2026-11-28&span=3`);
    assert.equal(ok.status, 200);
    assert.match(await ok.text(), /<trkseg>/);
  });

  test("首页：hero、统一搜索、版权页脚", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN", viewport: { width: 1440, height: 900 } });
    attachErrorCollector(page);

    // 记录山景头图的响应状态 —— 缺了它页面不会报错，但会静默地少一层质感
    let heroStatus: number | null = null;
    page.on("response", (r) => {
      if (r.url().includes("torres-del-paine-w-1280.webp")) heroStatus = r.status();
    });

    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.waitForTimeout(3000);

    assert.equal(await page.locator("h1").count(), 1, "首页应有唯一 h1");
    const slogan = (await page.locator("h1").innerText()).trim();
    assert.ok(slogan.length > 0, "h1 不应为空");

    // 参考天数和爬升用于选线，出发日期在详情页设置。
    const form = page.locator('form[role="search"]');
    assert.equal(await form.count(), 1, "应有统一搜索容器");
    assert.equal(await form.locator('input[name="q"]').count(), 1, "搜索容器缺少关键词输入");
    assert.equal(await form.locator('button[type="submit"]').count(), 1, "搜索容器缺少提交按钮");
    assert.equal(
      await form.locator('input[name="start"]').count(),
      0,
      "首页搜索容器不该有日期字段（日期在路线详情页设置）",
    );

    /*
     * 安全文案：是产品对用户的安全承诺，改掉要有人知道。
     *
     * 只断言**句子**，不断言"安全提醒"这个标题 —— 那是视觉呈现，
     * 用户可以要求去掉框、去掉标题（已发生过一次），
     * 但两句话本身必须在。
     */
    const body = await page.locator("body").innerText();
    assert.ok(body.includes("本站内容仅供参考，不构成通行许可"), "首页缺少免责句");
    assert.ok(body.includes("户外有风险，出行需谨慎"), "首页缺少风险提示句");

    // 版权
    const footer = await page.locator("footer").innerText();
    assert.ok(/©/.test(footer), "页脚缺少版权符号");
    assert.ok(footer.includes("hikeer.vip"), "页脚缺少域名");

    assert.equal(heroStatus, 200, `山景头图应返回 200，实际 ${heroStatus}`);

    await form.locator('[name=q]').fill("麦理浩径");
    await form.locator('[name=days]').selectOption("4-7");
    await form.locator('[name=climb]').selectOption("1000");
    await form.locator('button[type=submit]').click();
    await page.getByText("匹配 0 条路线").waitFor();
    await form.locator('[name=climb]').selectOption("6000");
    await form.locator('button[type=submit]').click();
    await page.getByRole("button", { name: /麦理浩径/ }).click();
    await page.getByRole("link", { name: /进入路线工作台/ }).click();
    await page.locator('[aria-controls=panel-review]').click();
    const review = page.locator("#panel-review");
    await review.locator("input").first().check();
    await review.getByText("1 / 3").waitFor();
    await review.getByRole("button", { name: /查看补给与下撤/ }).click();
    await page.locator("#panel-supply").waitFor();
    await page.close();
  });

  test("列表页渲染出卡片与地图", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN", viewport: { width: 1600, height: 950 } });
    attachErrorCollector(page);

    await page.goto(`${BASE}/?browse=1`, { waitUntil: "networkidle" });
    await page.waitForTimeout(4000);

    const cards = await page.locator("article").count();
    assert.ok(cards >= 10, `卡片数应 ≥10，实际 ${cards}`);

    const card = page.locator("article").filter({ has: page.getByRole("button", { name: "地图", exact: true }) }).first();
    await card.getByRole("button", { name: "地图", exact: true }).click();
    await card.locator(".leaflet-container").waitFor({ timeout: 5000 });
    await card.getByRole("button", { name: "实景", exact: true }).click();
    await card.locator("img").first().waitFor();

    await page.close();
  });

  test("从列表点进工作台（这条路径曾经崩过）", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN", viewport: { width: 1600, height: 950 } });
    attachErrorCollector(page);

    await page.goto(`${BASE}/?browse=1`, { waitUntil: "networkidle" });
    await page.waitForTimeout(4000);

    // 用 href 选择器而不是文案 —— 按钮改成"进入工作台"也不会让测试碎掉
    const entry = page.locator('a[href^="/route/"]:has(h3)').first();
    assert.ok((await entry.count()) > 0, "卡片上应有进入工作台的入口");

    await entry.click();
    await page.waitForURL(/\/route\//, { timeout: 20_000 });
    await page.waitForTimeout(6000);

    const maps = await page.locator(".leaflet-container").count();
    assert.equal(maps, 1, `工作台应只有 1 张地图，实际 ${maps}`);

    await page.close();
  });

  test("工作台渲染出左栏地图、剖面与右栏各分区", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN", viewport: { width: 1600, height: 950 } });
    attachErrorCollector(page);

    await page.goto(`${BASE}/route/kailash-kora`, { waitUntil: "networkidle" });
    await page.waitForTimeout(6000);

    assert.equal(await page.locator(".leaflet-container").count(), 1, "应有地图");
    assert.equal(
      await page.locator('svg[aria-label*="地形剖面"]').count(),
      1,
      "应有地形剖面",
    );

    for (const id of ["sec-days", "sec-gear", "sec-weather", "sec-stats"]) {
      assert.equal(await page.locator("#" + id).count(), 1, id);
    }
    for (const [tab, section] of [["policy", "permit"], ["supply", "supply"], ["sources", "sources"]]) {
      await page.locator(`button[aria-controls="panel-${tab}"]`).click();
      assert.ok(await page.locator("#sec-" + section).isVisible(), section);
    }

    /*
     * 来源默认折叠。
     *
     * 断言的是"折叠生效"而不是"显示 3 条" —— 具体条数是个会调整的版式选择，
     * 写死它只会让测试变脆。真正要保住的是：**一屏之内看不完所有来源**，
     * 否则二三十条会把右栏淹掉。
     */
    const sources = await page.evaluate(() => {
      const card = document.querySelector("#sec-sources");
      if (!card) return null;
      const all = card.querySelectorAll("li a[target='_blank']");
      const shown = [...all].filter((a) => !a.closest("details"));
      return { total: all.length, shown: shown.length };
    });
    assert.ok(sources && sources.total > 0, "来源卡应有条目");
    assert.ok(
      sources!.shown < sources!.total,
      `来源应折叠：实际全部 ${sources!.total} 条、可见 ${sources!.shown} 条`,
    );

    await page.close();
  });

  test("剖面悬停驱动地图定位点（双栏联动契约）", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN", viewport: { width: 1600, height: 950 } });
    attachErrorCollector(page);

    await page.goto(`${BASE}/route/kailash-kora`, { waitUntil: "networkidle" });
    await page.waitForTimeout(6000);

    const svg = page.locator('svg[aria-label*="地形剖面"]');
    await svg.scrollIntoViewIfNeeded();
    const box = await svg.boundingBox();
    assert.ok(box, "剖面应有可见区域");

    const cursorPath = () =>
      page.evaluate(() => {
        const el = document.querySelector(".hikeer-cursor");
        return el?.getAttribute("d") ?? null;
      });

    const before = await cursorPath();
    await page.mouse.move(box!.x + box!.width * 0.35, box!.y + box!.height * 0.5);
    await page.waitForTimeout(500);
    const mid = await cursorPath();
    await page.mouse.move(box!.x + box!.width * 0.8, box!.y + box!.height * 0.5);
    await page.waitForTimeout(500);
    const end = await cursorPath();

    assert.ok(before && mid && end, "地图上应存在定位点（.hikeer-cursor）");
    assert.ok(
      before !== mid && mid !== end,
      "悬停剖面时地图定位点必须移动 —— 这是双栏联动的核心契约",
    );

    await page.close();
  });

  test("往返导航不残留地图实例", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN", viewport: { width: 1600, height: 950 } });
    attachErrorCollector(page);

    await page.goto(`${BASE}/?browse=1`, { waitUntil: "networkidle" });
    await page.waitForTimeout(4000);

    for (let i = 0; i < 2; i++) {
      await page.locator('a[href^="/route/"]:has(h3)').first().click();
      await page.waitForURL(/\/route\//, { timeout: 20_000 });
      await page.locator(".leaflet-container").waitFor();
      await page.goBack();
      const card = page.locator("article").filter({ has: page.getByRole("button", { name: "地图", exact: true }) }).first();
      await card.waitFor();
      assert.ok(await page.locator("article").count() >= 10);
      // 卡片默认显示实景，按需打开地图后应只有一个实例。
      const maps = page.locator(".leaflet-container");
      assert.equal(await maps.count(), 0);
      await card.getByRole("button", { name: "地图", exact: true }).click();
      await card.locator(".leaflet-container").waitFor();
      assert.equal(await maps.count(), 1);
      await card.getByRole("button", { name: "实景", exact: true }).click();
      await maps.waitFor({ state: "detached" });
    }

    await page.close();
  });

  /*
   * 三个底图图层都要能真的出图。
   *
   * 这条是被用户截图逼出来的：街道图那一档用了 Carto，
   * 而 Carto 现在需要 API key —— 不带 key 会返回一张 2KB 的
   * 「API KEY REQUIRED」占位图，**HTTP 状态码仍然是 200**。
   *
   * 我当初"验证"这个源时只看了状态码和字节数就放行了。
   *
   * ── 为什么不用网络监听 ──
   *
   * 第一版是监听 response 事件量体积，结果切回上一个图层时
   * 瓦片命中**浏览器缓存、根本不发请求**，得到"一张都没请求到"的假失败。
   * 改成从 DOM 取出当前实际加载的瓦片 URL，再主动请求它量体积 ——
   * 既不受缓存影响，验的也确实是**页面上正在用的那个源**。
   */
  test("三个底图图层都返回真实瓦片（不是占位图）", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN", viewport: { width: 1400, height: 900 } });
    attachErrorCollector(page);

    /*
     * ⚠ 判据是"**瓦片之间是否有差异**"，不是单纯看体积大小。
     *
     * 一开始我设了"每张瓦片必须 ≥4KB"，实测直接把街道图判成了故障：
     *    街道图(OSM)  最小 1,229B  中位 5,267B
     * 青藏高原上大片空白区域的瓦片本来就只有 1KB 出头 ——
     * **比 Carto 占位图（2,049B）还小**。体积阈值分不清"稀疏地形"和"占位图"。
     *
     * 真正能分清的是另一个特征：**占位图每张都完全一样**（服务方返回同一张图），
     * 而真实瓦片各有各的内容，大小自然不同。实测三个源 12 张瓦片有 12 个不同值。
     *
     * 顺带保留一个"整体太小"的下限，用来兜住"整片都是空图"的情况。
     */
    const MIN_DISTINCT_SIZES = 3;
    const MIN_LARGEST_BYTES = 1500;

    /*
     * 收集**浏览器自己收到的**瓦片响应。
     *
     * ── 为什么不用 page.request.get() ──
     *
     * 试过从 DOM 取瓦片 URL 再用 `page.request` 主动请求 ——
     * 不行：Playwright 的 APIRequestContext 走的是 **Node 的 HTTP 栈**，
     * 和 curl 同一套网络路径。而实测 opentopomap / OSM **只有浏览器能到达**
     * （curl 一律 HTTP 000），于是那条测试稳定超时。
     * 要验证"浏览器能不能用这个源"，就必须用浏览器自己的请求。
     *
     * ── 为什么每档只测一次 ──
     *
     * 更早的版本是"切回上一个图层再测"，结果命中**浏览器缓存、不发请求**，
     * 得到"一张都没请求到"的假失败。这里的顺序是首屏(地形图) → 卫星 → 街道，
     * 三个域名各不相同，每次切换都必然发新请求。
     */
    const buckets: Record<string, number[]> = { topo: [], satellite: [], street: [] };
    let current = "topo";
    page.on("response", (r) => {
      if (!/tile|MapServer/.test(r.url()) || r.status() !== 200) return;
      void r
        .body()
        .then((buf) => buckets[current].push(buf.length))
        .catch(() => {});
    });

    // 首屏就是地形图
    await page.goto(`${BASE}/route/kailash-kora`, { waitUntil: "networkidle" });
    await page.waitForTimeout(5000);

    for (const [label, key] of [
      ["卫星影像", "satellite"],
      ["街道图", "street"],
    ] as const) {
      current = key;
      await page.locator(`button:has-text("${label}")`).click();
      await page.waitForTimeout(4500);
    }

    for (const [key, label] of [
      ["topo", "地形图"],
      ["satellite", "卫星影像"],
      ["street", "街道图"],
    ] as const) {
      const sizes = buckets[key];
      assert.ok(sizes.length >= 6, `${label}：只请求到 ${sizes.length} 张瓦片，样本不足`);

      const distinct = new Set(sizes).size;
      assert.ok(
        distinct >= MIN_DISTINCT_SIZES,
        `${label}：${sizes.length} 张瓦片只有 ${distinct} 种大小（全部 ${sizes[0]}B）—— 疑似服务方返回同一张占位图`,
      );

      const largest = Math.max(...sizes);
      assert.ok(
        largest >= MIN_LARGEST_BYTES,
        `${label}：最大的瓦片只有 ${largest}B —— 整片都是空图或错误响应`,
      );
    }

    await page.close();
  });

  /*
   * 底图源不可达时要自动降级，并且**署名跟着换、界面上说明**。
   *
   * 这条覆盖的是"服务方挂掉"这一整类风险：Carto 那次就是没人测这个，
   * 结果街图层静默变成占位图。这里用请求拦截**主动制造**故障 ——
   * 靠真实的网络故障不可复现，而这条链子必须每次都能被验证。
   *
   * 三件事都要成立：
   *   ① 自动切到候选链里的下一个源
   *   ② 署名同步（Leaflet 的 setUrl 不碰 attribution，署名错了等同没署名）
   *   ③ 界面上明确告知，而不是静默换源
   */
  test("底图源不可达时自动降级，且署名与提示同步", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN", viewport: { width: 1400, height: 900 } });
    /*
     * ⚠ 这里**故意不挂**全局错误收集器。
     * 本测试主动拦截瓦片请求，浏览器必然报 ERR_CONNECTION_FAILED，
     * 挂上去会让"全流程控制台零错误"那条稳定失败 —— 那是测试自己造的噪音，
     * 不是应用的问题。
     */

    // 拦掉地形图的首选源（OpenTopoMap），模拟服务方不可达
    await page.route("**/*opentopomap.org/**", (r) => r.abort("connectionfailed"));

    await page.goto(`${BASE}/route/kailash-kora`, { waitUntil: "domcontentloaded" });
    // 看门狗 6s + 换源重载，给足时间
    await page.waitForTimeout(15000);

    const r = await page.evaluate(() => {
      const ok = [...document.querySelectorAll(".leaflet-tile")].filter(
        (el) => (el as HTMLImageElement).naturalWidth > 0,
      );
      const host = ok.length ? new URL((ok[0] as HTMLImageElement).src).host : null;
      const attr =
        document.querySelector(".leaflet-control-attribution")?.textContent ?? "";
      const cands = [...document.querySelectorAll("div")].filter((d) =>
        /底图已降级/.test(d.textContent ?? ""),
      );
      return {
        host,
        tiles: ok.length,
        attr,
        note: cands.length ? (cands[cands.length - 1].textContent ?? "") : null,
      };
    });

    assert.ok(r.tiles > 0, "降级后应当有瓦片加载成功");
    assert.ok(
      r.host && !r.host.includes("opentopomap"),
      `降级后不该还在用被拦掉的源，实际 ${r.host}`,
    );
    assert.ok(
      (r.host.includes("openstreetmap.org") ? /OpenStreetMap/i : /Esri/i).test(r.attr) && !/OpenTopoMap/i.test(r.attr),
      `署名应同步为降级后的源，实际「${r.attr}」`,
    );
    assert.ok(r.note && r.note.includes("降级"), "界面应提示已降级，而不是静默换源");

    await page.close();
  });

  /*
   * 剖面里的文字不能互相压、也不能压到色块上。
   *
   * 这条是被真实反馈逼出来的：坡度图例绝对定位在右下角，正好压住 km 刻度；
   * 两端里程碑的标签被裁掉一半；末尾那个"卡斯村"掉进了坡度热力带里。
   * 三个问题我的眼睛都没发现，是用户截图指出来的。
   *
   * 所以这里量**外接框**，而不是靠肉眼 —— 顺便覆盖多个视口宽度，
   * 因为重叠是响应式的，某一档正常不代表别的档正常。
   */
  test("剖面文字不重叠、不压色块（跨视口宽度）", async (t) => {
    if (skipReason) return t.skip(skipReason);

    for (const width of [1280, 1440, 1600, 1920]) {
      const page = await browser!.newPage({ locale: "zh-CN", viewport: { width, height: 950 } });
      attachErrorCollector(page);
      await page.goto(`${BASE}/route/changpinggou-bipenggou-traverse`, { waitUntil: "networkidle" });
      await page.waitForTimeout(4000);

      const r = await page.evaluate(() => {
        const svg = document.querySelector('svg[aria-label*="地形剖面"]');
        if (!svg) return { missing: true } as const;

        const boxes: { s: string; x: number; y: number; r: number; b: number }[] = [];
        svg.querySelectorAll("text").forEach((el) => {
          const bb = el.getBoundingClientRect();
          if (bb.width > 0 && bb.height > 0) {
            boxes.push({
              s: el.textContent.slice(0, 12),
              x: bb.x,
              y: bb.y,
              r: bb.right,
              b: bb.bottom,
            });
          }
        });

        // 坡度图例现在是 HTML，也要一起量
        document.querySelectorAll("span").forEach((el) => {
          if (!/平缓|缓坡|陡坡|极陡/.test(el.textContent) || el.children.length) return;
          const bb = el.getBoundingClientRect();
          if (bb.width > 0) {
            boxes.push({ s: el.textContent.trim(), x: bb.x, y: bb.y, r: bb.right, b: bb.bottom });
          }
        });

        const hits: string[] = [];
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i];
            const c = boxes[j];
            const ox = Math.min(a.r, c.r) - Math.max(a.x, c.x);
            const oy = Math.min(a.b, c.b) - Math.max(a.y, c.y);
            if (ox > 1 && oy > 1) hits.push(`${a.s} ↔ ${c.s}`);
          }
        }

        // 文字不能掉进坡度热力带：拿坡带矩形的屏幕顶边比对
        const bandTops: number[] = [];
        svg.querySelectorAll("rect").forEach((el) => {
          if (el.hasAttribute("data-slope-band")) {
            bandTops.push(el.getBoundingClientRect().top);
          }
        });
        const bandTop = bandTops.length ? Math.min(...bandTops) : Infinity;
        /*
         * 只检查**图表内部**的标签。
         * km 刻度（"20km"）本来就排在坡度带下方，那是刻意的版式 ——
         * 把它们一起算进来会得到一个永远失败的断言。
         * 真正要保证的是里程碑这类图内标签不掉进色块里。
         */
        const inBand = boxes
          .filter((bx) => !/^\d+km$/.test(bx.s))
          .filter((bx) => bandTop !== Infinity && bx.y > bandTop - 1)
          .map((bx) => bx.s);

        return { hits, inBand, count: boxes.length };
      });

      assert.ok(!("missing" in r), `${width}px：找不到剖面`);
      assert.deepEqual(r.hits, [], `${width}px 剖面文字重叠：${r.hits.join(" / ")}`);
      assert.deepEqual(r.inBand, [], `${width}px 有文字压进坡度带：${r.inBand.join(" / ")}`);

      await page.close();
    }
  });

  /*
   * Leaflet 的 z-index 必须被关在地图容器内。
   *
   * 用户的手机录屏暴露了这个 bug：滚动路线列表时，卡片里的地图和
   * 署名（leaflet-control, z-index 800）**压到了吸顶头栏上面**，
   * 整块顶部看起来"花了"。
   *
   * 根因：地图容器默认 z-index:auto、不创建层叠上下文，
   * Leaflet 内部的 pane(400) / control(800) 于是逃到**根层叠上下文**，
   * 直接盖过 sticky 头栏（z-30）和 TripBar（z-10）。
   *
   * 修法是给容器加 `isolation: isolate`。这条测试问浏览器
   * "头栏位置最上层是谁" —— 只要答案里出现 leaflet，就是回归了。
   */
  test("Leaflet 不越出地图容器（头栏不被地图盖住）", async (t) => {
    if (skipReason) return t.skip(skipReason);
    for (const width of [390, 1440]) {
      const page = await browser!.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
      attachErrorCollector(page);
      await page.goto(`${BASE}/?browse=1`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(6000);
      // 滚动到卡片穿到吸顶栏下面，正是出问题的那一屏
      await page.evaluate(() => window.scrollTo(0, 480));
      await page.waitForTimeout(900);

      const r = await page.evaluate(() => {
        const header = document.querySelector("header");
        const box = header?.getBoundingClientRect();
        if (!box) return { missing: true } as const;
        // 头栏区域取几个点，问最上层是谁
        const pts: [number, number][] = [
          [box.width * 0.5, box.top + box.height * 0.5],
          [box.width * 0.15, box.top + box.height * 0.4],
          [box.width * 0.85, box.top + box.height * 0.6],
        ];
        return {
          hits: pts
            .map(([x, y]) => document.elementFromPoint(x, y))
            .filter(Boolean)
            .map((e) => (e as HTMLElement).className?.toString().slice(0, 60) ?? ""),
          // TripBar 区域也查一遍
          trip: (() => {
            const bar = document.querySelector('div.sticky[class*="top-"]');
            const b = bar?.getBoundingClientRect();
            if (!b) return [];
            return [
              document.elementFromPoint(b.width * 0.5, b.top + 20),
              document.elementFromPoint(b.width * 0.2, b.top + 40),
            ]
              .filter(Boolean)
              .map((e) => (e as HTMLElement).className?.toString().slice(0, 60) ?? "");
          })(),
        };
      });

      assert.ok(!("missing" in r), `${width}px：找不到头栏`);
      const leaked = [...r.hits, ...r.trip].filter((c) => c.includes("leaflet"));
      assert.deepEqual(
        leaked,
        [],
        `${width}px：Leaflet 元素跑到了头栏/TripBar 上层 —— ${leaked.join(" / ")}`,
      );
      await page.close();
    }
  });

  test("滚动模型：全幅头图下双端整页滚动，桌面地图吸顶", async (t) => {
    if (skipReason) return t.skip(skipReason);

    const probe = async (width: number) => {
      const page = await browser!.newPage({ locale: "zh-CN", viewport: { width, height: 844 } });
      attachErrorCollector(page);
      await page.goto(`${BASE}/route/maclehose-trail`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(5000);
      if (width < 1024) {
        await page.getByRole("button", { name: "路线与海拔" }).click();
        await page.locator("dialog .leaflet-container").waitFor({ timeout: 6000 });
      }
      const r = await page.evaluate(() => {
        const map = document.querySelector(".leaflet-container");
        let sticky = map?.parentElement;
        while (sticky && getComputedStyle(sticky).position !== "sticky") sticky = sticky.parentElement;
        const kpi = document.querySelector("#edit-trip");
        let box = kpi as HTMLElement | null;
        while (box && getComputedStyle(box).overflowY !== "auto") box = box.parentElement;
        return {
          pageScrollable: document.documentElement.scrollHeight > window.innerHeight + 2,
          innerScroll: box ? box.scrollHeight - box.clientHeight : 0,
          mapSticky: !!sticky,
          mapHeight: Math.round(
            document.querySelector(".leaflet-container")?.getBoundingClientRect().height ?? 0,
          ),
        };
      });
      await page.close();
      return r;
    };

    const mobile = await probe(390);
    assert.ok(mobile.pageScrollable, "移动端应当整页滚动");
    assert.equal(mobile.innerScroll, 0, `移动端内容区不该有内部滚动（溢出 ${mobile.innerScroll}px）`);
    assert.ok(mobile.mapHeight > 200, `移动端地图高度只有 ${mobile.mapHeight}px`);

    const desktop = await probe(1440);
    assert.ok(desktop.pageScrollable);
    assert.ok(desktop.mapSticky);
    assert.equal(desktop.innerScroll, 0);
    assert.ok(desktop.mapHeight > 200);
  });

  /*
   * **每一条**路线页都要零错误。
   *
   * 这条是被真实漏检逼出来的：原来只测 `/route/kailash-kora` 一条，
   * 于是两个 bug 长期藏在别的路线里 ——
   *
   *   · 雨崩：里程刻度少画一个 → hydration 失败（浮点边界，见 ProfilePane 注释）
   *   · 崎藏沟：坡度色带 key 冲突（轨迹含重复坐标点）
   *
   * 两条都只在**特定数据**下触发。抽查一条路线等于没查。
   * 15 条 × 4 秒 ≈ 1 分钟，这个代价换"数据相关的 bug 无处可藏"是划算的。
   */
  test("全部路线页零控制台错误", async (t) => {
    if (skipReason) return t.skip(skipReason);
    const page = await browser!.newPage({ locale: "zh-CN", viewport: { width: 1440, height: 900 } });
    attachErrorCollector(page);

    await page.goto(`${BASE}/?browse=1`, { waitUntil: "networkidle" });
    const ids = await page.evaluate(() =>
      [
        ...new Set(
          [...document.querySelectorAll('a[href^="/route/"]')].map((a) =>
            (a.getAttribute("href") ?? "").split("?")[0].replace("/route/", ""),
          ),
        ),
      ].filter(Boolean),
    );
    assert.ok(ids.length >= 10, `只发现 ${ids.length} 条路线，样本太少`);

    const bad: string[] = [];
    for (const id of ids) {
      const before = consoleErrors.length;
      await page.goto(`${BASE}/route/${id}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(4000);
      if (consoleErrors.length > before) {
        bad.push(`${id}: ${consoleErrors[before]}`);
      }
    }

    assert.deepEqual(bad, [], `${ids.length} 条路线中有 ${bad.length} 条报错：\n` + bad.join("\n"));
    await page.close();
  });

  /*
   * 放在最后：它断言的是**整个流程累积下来的**控制台错误。
   * 上面两个真实 bug（Leaflet 生命周期、hydration 失败）都会在这里现形，
   * 而且不需要为它们各写一条专门的断言。
   */
  test("全流程控制台零错误", () => {
    if (skipReason) return;
    assert.deepEqual(
      consoleErrors,
      [],
      `控制台出现了 ${consoleErrors.length} 条错误：\n` +
        consoleErrors.slice(0, 5).map((e) => `  · ${e}`).join("\n"),
    );
  });
});
