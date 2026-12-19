import { test, expect } from "@playwright/test";
test("saved trips persist, reverse, edit and delete on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  // The site opens on favorites, as a plain page without the map sheet.
  await expect(page.locator(".firstTrip")).toBeVisible();
  await expect(page.locator(".station,.journey")).toHaveCount(0);
  await expect(page.locator(".handle")).toBeHidden();
  await page.getByRole("button", { name: "回家", exact: true }).click();
  await page.locator(".picker input").last().click();
  await page.locator(".picker input").last().fill("Stazione AV");
  await page.locator(".picker .pop button").first().click();
  await page.locator(".primary").click();
  await page.getByRole("button", { name: "添加行程" }).click();
  await expect(page.locator(".picker input").first()).toHaveValue(
    /Stazione AV/,
  );
  await expect(page.locator(".picker input").last()).toHaveValue("Stazione FS");
  await expect(page.locator(".journeyName input")).toHaveValue("上班");
  await page.locator(".primary").click();
  await page.reload();
  await expect(page.locator(".journey")).toHaveCount(2);
  await expect(page.locator(".tripSummary")).toHaveCount(2);
  await page.locator(".tripSummary").first().click();
  await expect(page.locator(".tripLeg").first()).toContainText("Stazione FS");
  await expect(page.locator(".routePin.start")).toHaveAttribute(
    "title",
    "Stazione FS",
  );
  await expect(page.locator(".routePin.finish")).toHaveAttribute(
    "title",
    /Stazione AV/,
  );
  await page.locator(".journeyTitle > b").last().click();
  await expect(page.locator(".routePin.start")).toHaveAttribute(
    "title",
    /Stazione AV/,
  );
  await expect(page.locator(".routePin.finish")).toHaveAttribute(
    "title",
    "Stazione FS",
  );
  await expect(page.locator(".journey.expanded")).toHaveCount(1);
  await page.locator(".tripStatus").last().click();
  await expect(page.locator(".routePin")).toHaveCount(0);
  await page.locator(".journeyTitle .icon").first().click();
  await page.locator(".journeyName input").fill("去学校");
  await page.locator(".primary").click();
  await expect(page.locator(".journey").first()).toContainText("去学校");
  await page.locator(".journeyTitle .icon").first().click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator(".deleteJourney").click();
  await page.reload();
  await expect(page.locator(".journey")).toHaveCount(1);
  await expect(page.locator(".journey")).toContainText("上班");
});
test("saved trip GPS matches the exact trip and service date and hides missing positions", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "journeys",
      JSON.stringify([
        { id: "a", name: "上班", from: "RE310124", to: "RE343033" },
      ]),
    ),
  );
  let showBus = false;
  let arrived = false;
  await page.route("**/api/line?*", (route) =>
    route.fulfill({
      json: {
        line: "RE05",
        trip: "A",
        patterns: [],
        points: [
          [10.63, 44.697],
          [10.6426, 44.697],
          [10.654, 44.725],
        ],
        stops: [
          {
            id: "RE310240",
            seq: 0,
            platform: "RE310240",
            point: [10.63, 44.697],
          },
          {
            id: "RE310124",
            seq: 1,
            platform: "RE310124",
            point: [10.6426, 44.697],
          },
          {
            id: "RE343033",
            seq: 2,
            platform: "RE343033",
            point: [10.654, 44.725],
          },
        ],
      },
    }),
  );
  await page.route("**/api/live?*", async (route) => {
    const now = Math.floor(Date.now() / 1000);
    const leg = {
      line: "RE05",
      from: "RE310124",
      end: "RE343033",
      time: now + 360,
      until: now + 1200,
      trip: "A",
      date: "20261216",
      to: "Mancasale",
      platform: "RE310124",
      delay: 120,
      arrivalDelay: 60,
      seq: 1,
    };
    const bus = {
      id: "100",
      line: leg.line,
      point: arrived ? [10.6426, 44.697] : [10.63, 44.697],
      next: leg.from,
      nextSeq: 1,
      time: arrived ? now : now - 15,
      bearing: 60,
      trip: leg.trip,
      date: leg.date,
      stopped: arrived,
      delay: 0,
      to: leg.to,
    };
    await route.fulfill({
      json: {
        gps: now,
        predictions: now,
        now,
        covered: true,
        stop: "RE310124",
        arrivals: [],
        buses: [
          { ...bus, id: "200", date: "20261215" },
          { ...bus, id: "300", trip: "B" },
          ...(showBus ? [bus] : []),
        ],
        journeys: [
          {
            from: leg.from,
            to: leg.end,
            options: [[{ ...leg, time: now - 5, delay: 0 }], [leg]],
          },
        ],
      },
    });
  });
  await page.goto("/");
  await expect(page.locator(".tripGPS")).toContainText("暂无定位");
  await expect(page.locator(".tripSummary .eta")).toContainText("分钟");
  await expect(page.locator(".tripStatus")).toContainText("晚点 2 分钟");
  await page.locator(".tripSummary").click();
  await expect(page.locator(".boardHere")).toContainText("上车");
  await expect(page.locator(".leaveHere")).toContainText("下车");
  await expect(page.locator(".routePin")).toHaveCount(2);
  await expect(page.locator(".chosen")).toHaveCount(0);
  showBus = true;
  await page.locator(".status button").click();
  await expect(page.locator(".tripGPS")).toContainText("下一站 · Stazione FS");
  await expect(page.locator(".journey.expanded .legLocation")).toContainText(
    "#100",
  );
  await expect(page.locator(".legLocation")).toContainText("距上车 1 站");
  await expect(page.locator(".chosen")).toHaveCount(1);
  await expect(page.locator(".chosen")).toHaveAttribute("title", /100/);
  await expect(page.locator(".journeys")).toBeVisible();
  await page.locator(".tripGPS").click();
  await expect(page.locator(".busInfo")).toContainText("#100");
  await expect(page.locator(".chosen")).toBeVisible();
  await expect(page.locator(".timeline.boarding")).toContainText("Stazione FS");
  await expect(page.locator(".timeline.alighting")).toContainText(
    "Stazione AV",
  );
  await expect(page.locator(".routePin")).toHaveCount(2);
  await expect(page.locator(".nextTag")).toHaveText("下一站");
  const marker = page.locator(".movingBus");
  await expect(marker).toBeVisible();
  const old = await marker.getAttribute("style");
  arrived = true;
  await page.locator(".status button").click();
  await expect(page.locator(".nextTag")).toHaveText("停靠站");
  await expect(marker).not.toHaveAttribute("style", old!);
  await page.locator(".trackTitle button").click();
  await expect(page.locator(".timeline")).toHaveCount(3);
  await page.locator(".back").click();
  await expect(page.locator(".journey")).toContainText("上班");
});
test("vehicle arrows follow the latest bearing, including 0°, and disappear when unknown", async ({
  page,
}) => {
  let bearing: number | null = 0;
  await page.route("**/api/live?*", async (route) => {
    const now = Math.floor(Date.now() / 1000);
    await route.fulfill({
      json: {
        gps: now,
        predictions: now,
        now,
        covered: true,
        stop: "RE310124",
        arrivals: [],
        buses: [
          {
            id: "test",
            trip: "",
            date: "",
            line: "RE01",
            point: [10.63, 44.697],
            time: now,
            bearing,
            stopped: true,
            next: "RE310124",
            to: "Albinea",
            delay: null,
          },
        ],
      },
    });
  });
  await page.goto("/");
  const arrow = page.locator(".vehicle .bearing");
  await expect(arrow).toBeVisible();
  await expect(arrow).toHaveAttribute("style", /rotate\(0deg\)/);
  bearing = 90;
  await page.locator(".status button").click();
  await expect(arrow).toHaveAttribute("style", /rotate\(90deg\)/);
  await page.locator(".vehicle").click();
  await expect(page.locator(".busHeading")).toContainText("东 90°");
  await expect(page.locator(".busHeading")).toContainText("Albinea");
  await expect(page.locator(".busInfo button")).toContainText("停靠站");
  bearing = null;
  await page.locator(".status button").click();
  await expect(arrow).toHaveCount(0);
  await expect(page.locator(".busHeading")).toContainText("暂无航向");
});
test("search, location, route detail, plan and favorites", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto("/");
  // Desktop browsers ignore the viewport meta, so the page size control stays hidden there.
  await expect(page.locator(".size")).toHaveCount(0);
  await page.locator("nav button").nth(1).click();
  await expect(page.locator("h1")).toHaveText("Stazione FS");
  await expect(page.locator(".drop")).toBeVisible();
  await expect(page.locator(".arrMain").first()).toBeVisible();
  await expect(page.locator(".star")).toHaveCount(0);
  await page.locator(".boardTitle select").selectOption("RE05");
  await expect(page.locator(".arrMain .badge").first()).toHaveText("5");
  await page.locator(".arrMain").first().click();
  await expect(page.locator(".actions")).toContainText("站点编号");
  await page.locator(".actions button").first().click();
  await expect(page.locator(".lineTitle .badge")).toHaveText("5");
  await expect(page.locator(".timeline").first()).toBeVisible();
  await page.locator(".search input").fill("Caserma Zucchi");
  await page.locator(".stopRow .listItem").first().click();
  await expect(page.locator("h1")).toHaveText("Caserma Zucchi");
  await page.getByText("附近站点", { exact: true }).click();
  await expect(page.locator(".stopRow").first()).toContainText("Stazione FS");
  await page.locator(".stopRow .listItem").first().click();
  await page.locator("nav button").nth(3).click();
  await page.locator(".picker input").last().click();
  await page.locator(".picker input").last().fill("Stazione AV");
  await page.locator(".picker .pop button").first().click();
  await page.locator(".primary").click();
  await expect(
    page.getByRole("link", { name: "用 Google 地图规划" }),
  ).toHaveAttribute("href", /travelmode=transit/);
  await expect(page.locator(".plan,.planner .empty").first()).toBeVisible();
  await page.getByRole("button", { name: "收藏行程" }).click();
  await page.locator(".journeyName input").fill("高铁站");
  await page.locator(".primary").click();
  await expect(page.locator(".journey")).toContainText("高铁站");
  await page.locator(".lang select").selectOption("it");
  await expect(page.locator("nav")).toContainText("Preferiti");
  await page.reload();
  await page.getByText("Preferiti", { exact: true }).click();
  await expect(page.locator(".journey")).toContainText("Stazione FS");
  await expect(page.locator(".stopRow")).toHaveCount(0);
  expect(errors).toEqual([]);
});
test("mobile, stale GPS and timetable fallback", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(
    "**/api/live?*",
    async (route) => {
      const res = await route.fetch();
      const data = await res.json();
      await route.fulfill({
        json: { ...data, gps: data.now - 240, predictions: data.now - 240 },
      });
    },
    { times: 1 },
  );
  await page.goto("/");
  await page.locator("nav button").nth(1).click();
  await expect(page.locator(".search")).toBeVisible();
  await expect(page.locator(".stats")).toBeHidden();
  await expect(page.locator(".warn").last()).toContainText("实时数据暂不可用");
  await expect(page.locator(".arrMain").first()).toContainText("计划");
  await expect(page.locator(".vehicle")).toHaveCount(0);
  await page.locator(".handle button").first().click();
  await expect(page.locator("main")).toHaveClass("full");
  await page.locator(".lang select").selectOption("en");
  await page.locator("nav button").nth(2).click();
  await page.locator(".listItem").first().click();
  await expect(page.locator(".timeline").first()).toBeVisible();
  await page.locator(".timeline").nth(1).click();
  await expect(page.locator(".station")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
test("page size control rescales a zoomed-in phone and remembers the choice", async ({
  browser,
}, info) => {
  // A phone whose browser zoom leaves only 260 CSS pixels of width.
  const context = await browser.newContext({
    baseURL: info.project.use.baseURL,
    viewport: { width: 260, height: 560 },
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  });
  const page = await context.newPage();
  const width = () => page.evaluate(() => window.innerWidth);
  await page.goto("/");
  await expect(page.locator(".toast")).toContainText("页面大小");
  expect(await width()).toBe(260);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    260,
  );
  await page.locator(".size > button").click();
  for (let i = 0; i < 3; i++)
    await page.getByRole("button", { name: "缩小页面" }).click();
  await expect(page.locator(".sizeMenu b")).toHaveText("70%");
  await expect.poll(width).toBe(371);
  await page.reload();
  await expect(page.locator(".journeys")).toBeVisible();
  await expect.poll(width).toBe(371);
  await expect(page.locator(".toast")).toHaveCount(0);
  await page.locator(".size > button").click();
  await page.getByRole("button", { name: "恢复默认" }).click();
  await expect.poll(width).toBe(260);
  await page.getByRole("button", { name: "放大页面" }).click();
  await expect.poll(width).toBe(236);
  await context.close();
});
test("ticket shortcut, platform filter and direct journeys", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() =>
    localStorage.setItem(
      "journeys",
      JSON.stringify([
        { id: "a", name: "上班", from: "RE310124", to: "RE310240" },
        { id: "b", name: "回家", from: "RE310240", to: "RE310124" },
      ]),
    ),
  );
  const now = Math.floor(Date.now() / 1000);
  const leg = {
    line: "RE02",
    from: "RE310124",
    end: "RE310240",
    time: now + 360,
    until: now + 1320,
    trip: "sample",
    date: "20261216",
    to: "Corte Tegge",
    platform: "RE320128",
    delay: 60,
    arrivalDelay: 60,
    seq: 1,
    endSeq: 9,
  };
  const other = { ...leg, trip: "other", platform: "RE310124", to: "Rubiera" };
  await page.route("**/api/live?*", (route) =>
    route.fulfill({
      json: {
        gps: now,
        predictions: now,
        now,
        covered: true,
        stop: leg.from,
        buses: [],
        arrivals: [leg, other],
        journeys: [
          { from: leg.from, to: leg.end, options: [[leg]] },
          { from: leg.end, to: leg.from, options: [] },
        ],
      },
    }),
  );
  await page.route("**/api/plan?*", (route) =>
    route.fulfill({
      json: [
        [leg],
        [
          { ...leg, line: "RE03", trip: "first", until: now + 600 },
          { ...leg, time: now + 900 },
        ],
      ],
    }),
  );
  await page.goto("/");
  await expect(page.locator(".ticketStops")).toContainText("RE320128");
  await page.context().grantPermissions(["notifications"]);
  const bell = page.locator(".ticketTools button");
  await bell.click();
  await expect(bell).toHaveAttribute("aria-pressed", "true");
  await bell.click();
  await expect(bell).toHaveAttribute("aria-pressed", "false");
  await page.locator(".featureTrip").click();
  await expect(page.locator(".ticket")).toContainText("回家");
  await page.locator("nav button").nth(1).click();
  await expect(page.locator(".arrival")).toHaveCount(2);
  await page.getByRole("button", { name: "RE320128", exact: true }).click();
  await expect(page.locator(".arrival")).toHaveCount(1);
  await expect(page.locator(".arrival")).toContainText("Corte Tegge");
  await page.locator("nav button").nth(3).click();
  await page.locator(".picker input").last().fill("Latterie");
  await page.locator(".picker .pop button").first().click();
  await page.locator(".primary").click();
  await expect(page.locator(".plan")).toHaveCount(2);
  await expect(page.locator(".transferWait")).toContainText("5 分钟");
  await page.getByLabel("仅直达").check();
  await expect(page.locator(".plan")).toHaveCount(1);
});
