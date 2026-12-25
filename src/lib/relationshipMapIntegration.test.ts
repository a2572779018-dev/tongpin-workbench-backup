import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function readSource(url: URL): string {
  return readFileSync(url, "utf8").replace(/\r\n/g, "\n");
}

const page = readSource(
  new URL("../pages/RelationshipMapPage.tsx", import.meta.url),
);
const app = readSource(new URL("../App.tsx", import.meta.url));
const appShell = readSource(
  new URL("../components/AppShell.tsx", import.meta.url),
);
const notificationToolbarContext = readSource(
  new URL("../components/NotificationToolbarContext.tsx", import.meta.url),
);
const viteConfig = readSource(new URL("../../vite.config.ts", import.meta.url));
const preview = readSource(
  new URL("../features/relationship-map/preview.tsx", import.meta.url),
);
const relationshipStyles = readSource(
  new URL("../features/relationship-map/relationship-map.css", import.meta.url),
);
const appStyles = readSource(new URL("../styles.css", import.meta.url));
const preload = readSource(new URL("../../electron/preload.cjs", import.meta.url));
const electronMain = readSource(new URL("../../electron/main.cjs", import.meta.url));
const authContext = readSource(new URL("../auth/AuthContext.tsx", import.meta.url));
const relationshipApp = readSource(
  new URL(
    "../features/relationship-map/RelationshipMapApp.jsx",
    import.meta.url,
  ),
);
const personModal = readSource(
  new URL("../features/relationship-map/components/PersonModal.jsx", import.meta.url),
);
const detailPanel = readSource(
  new URL("../features/relationship-map/components/DetailPanel.jsx", import.meta.url),
);
const personNode = readSource(
  new URL("../features/relationship-map/components/PersonNode.jsx", import.meta.url),
);
const customerTreeEdge = readSource(
  new URL("../features/relationship-map/components/CustomerTreeEdge.jsx", import.meta.url),
);
const tongpinTheme = readSource(
  new URL("../features/relationship-map/tongpin-theme.css", import.meta.url),
);

describe("relationship map integration boundary", () => {
  it("mounts inside an isolated shadow root instead of a same-origin iframe", () => {
    expect(page).toContain("attachShadow");
    expect(page).not.toContain("<iframe");
    expect(page).not.toContain("URLSearchParams");
  });

  it("uses the authenticated user id and lazy-loads the feature", () => {
    expect(app).toContain('view === "relations" && session.user.role === "member"');
    expect(app).toContain("userId={session.user.id}");
    expect(app).toContain('lazy(async () =>');
  });

  it("does not publish the preview-only relationship html as a production entry", () => {
    expect(viteConfig).not.toContain("relationship.html");
    expect(preview).not.toContain("URLSearchParams");
    expect(preview).toContain('userId="preview-member"');
    expect(preview).toContain("previewMode");
  });

  it("keeps production graph data out of renderer localStorage", () => {
    expect(page).toContain("window.tongpin?.relationshipGraph");
    expect(page).toContain("allowLocalStorage={previewMode}");
    expect(preload).toContain('ipcRenderer.invoke("relationship-graph:open")');
    expect(preload).not.toContain("relationshipGraph: {\n    loadByUserId");
    expect(electronMain).toContain("verifyCurrentRelationshipMember");
    const memberRoleCheck = electronMain.indexOf(
      'if (current.role !== "member")',
    );
    expect(memberRoleCheck).toBeGreaterThan(-1);
    expect(memberRoleCheck).toBeLessThan(
      electronMain.indexOf("const controller = new AbortController()"),
    );
    expect(electronMain).toContain("assertMainRendererEvent(event)");
    expect(electronMain).not.toContain('ipcMain.handle("relationship-graph:list"');
  });

  it("keeps preview demo data out of the production loading and recovery states", () => {
    expect(relationshipApp).toContain("if (!allowLocalStorage) {");
    expect(relationshipApp).toContain("graph: blankGraphState()");
    expect(relationshipApp.indexOf("if (!allowLocalStorage) {")).toBeLessThan(
      relationshipApp.indexOf("const previewFallback = {")
    );
    expect(relationshipApp).toContain("if (!storageReady) {");
    expect(relationshipApp).toContain("本机安全存储服务暂时不可用，请重新打开同频后重试。");
    expect(relationshipApp).toContain("本机加密数据未被删除，也不会在此状态下被编辑或覆盖。");
  });

  it("shows a readable blocking recovery card with an explicit retry", () => {
    expect(relationshipApp).toContain("readableRelationshipStorageError(error)");
    expect(relationshipApp).toContain("Error invoking remote method");
    expect(relationshipApp).toContain("无法打开加密客户脉络图");
    expect(relationshipApp).toContain("onClick={retrySecureStorageOpen}");
    expect(relationshipApp).toContain("重新尝试");
    expect(relationshipStyles).toContain(".secure-storage-gate");
    expect(relationshipStyles).toContain("z-index: var(--layer-modal, 40)");
  });

  it("flushes encrypted graph changes before navigation, logout, close, and update install", () => {
    expect(app).toContain("relationshipExitInFlight");
    expect(app).toMatch(/relationshipGraph\s*\.\s*flushCurrent\(\)/);
    expect(app).toMatch(/\.flushCurrent\(\)\s*\.then\(\(flushed\) => \{\s*if \(flushed\) enter\(\);\s*\}\)/);
    expect(app).toMatch(
      /const enter = \(\) => \{\s*if \(currentAccountRef\.current !== session\?\.user\.id\) return;\s*onAccepted\?\.\(\);\s*setView\(nextView\);\s*\}/,
    );
    expect(authContext.indexOf("await persistSession(next)")).toBeLessThan(
      authContext.indexOf("setSessionState(next)"),
    );
    expect(authContext).toContain("await window.tongpin.relationshipGraph.flushCurrent()");
    expect(relationshipApp).toContain("secureStorage.onFlushRequest");
    expect(relationshipApp).toContain("persistTailRef.current");
    expect(electronMain).toContain('mainWindow.on("close", (event) =>');
    expect(electronMain).toContain("requestRelationshipRendererFlush()");
    expect(electronMain).toContain('autoUpdater.on("before-quit-for-update"');
    expect(electronMain).toContain('ipcMain.handle("updater:install", async');
    expect(electronMain).toContain(
      "function handleUpdaterInstallError() {\n  updateInstallInProgress = false;\n  relationshipQuitIntent = false;\n  relationshipWindowCloseApproved = false;",
    );
  });

  it("keeps Tongpin notices above relationship dialogs", () => {
    expect(relationshipStyles).toContain("z-index: var(--layer-modal, 40)");
    expect(appStyles).toContain("--layer-modal: 40");
    expect(appStyles).toContain("--layer-notice: 50");
    expect(appStyles).toContain("--layer-critical: 60");
  });

  it("presents the feature as a collaborated-customer map without legacy analysis controls", () => {
    expect(relationshipApp).toContain("客户脉络图");
    expect(relationshipApp).toContain("已合作客户");
    expect(relationshipApp).not.toContain("生成关系报告");
    expect(relationshipApp).not.toContain("关系层级筛选");
    expect(relationshipApp).not.toContain('className="data-button relation-add-button"');
  });

  it("uses the graph header as the only relationship-page toolbar and moves notifications into it", () => {
    expect(appShell).toContain('view !== "relations" && view !== "ai" ? (');
    expect(appStyles).toContain(
      ".app-frame--relations .app-content {\n  display: grid;\n  min-height: 0;\n  grid-template-rows: minmax(0, 1fr);",
    );
    expect(notificationToolbarContext).toContain("openNotificationDrawer");
    expect(page).toContain("useNotificationToolbar");
    expect(page).toContain("notificationUnread={notificationToolbar?.unread ?? 0}");
    expect(relationshipApp).toContain("relationship-notification-button");
    expect(relationshipApp).toContain("onClick={onOpenNotifications}");
    expect(relationshipApp.indexOf("relationship-notification-button")).toBeGreaterThan(
      relationshipApp.indexOf('className={`privacy-button'),
    );
  });

  it("shows identity meanings without repeating color names in customer selectors", () => {
    expect(personModal).toContain(
      "{identityColorLabel(optionColorKey, normalizedColorSemantics)}",
    );
    expect(detailPanel).toContain(
      "{identityColorLabel(colorKey, normalizedColorSemantics)}",
    );
    expect(personModal).not.toContain(
      "{COLOR_NAMES[optionColorKey]} · {identityColorLabel",
    );
    expect(detailPanel).not.toContain(
      "{COLOR_NAMES[colorKey]} · {identityColorLabel",
    );
    expect(personModal).toContain("{COLOR_NAMES[colorKey]}固定含义");
  });

  it("creates a customer from a node and lets the user choose the existing parent", () => {
    expect(personNode).toContain("data.onAddPerson?.(data.id)");
    expect(personNode).toContain("在此新增客户");
    expect(personModal).toContain("连接到");
    expect(personModal).toContain("暂不连接");
    expect(personModal).toContain("手机号");
    expect(personModal).toContain("微信号");
    expect(personModal).toContain("合作状态");
    expect(personModal).toContain("CUSTOMER_COOPERATION_OPTIONS");
    expect(relationshipApp).toContain('relationship: "客户引荐"');
  });

  it("maps collaborated and pending customer states to solid and dashed lines in real time", () => {
    expect(relationshipApp).toContain("已合作客户");
    expect(relationshipApp).toContain("待合作客户");
    expect(relationshipApp).toContain("isPendingCustomer ? \"7 8\" : undefined");
    expect(relationshipApp).toContain("peopleById.get(customerId)?.cooperationStatus");
    expect(customerTreeEdge).toContain("CUSTOMER_COOPERATION_STATUS.PENDING");
    expect(customerTreeEdge).toContain("const trunkStyle = { ...style, strokeDasharray: undefined }");
    expect(personModal).toContain('id="person-cooperation-status"');
  });

  it("supports both layouts while keeping identity colors independent from hierarchy", () => {
    expect(relationshipApp).toContain('layout === "horizontal"');
    expect(relationshipApp).toContain('layout === "pyramid"');
    expect(relationshipApp).toContain("changePersonIdentityColor");
    expect(personNode).toContain("person-node--identity-");
    expect(personNode).toContain("normalizeIdentityColorKey(data.colorKey)");
    expect(tongpinTheme).toContain(
      ".relationship-theme--tongpin .person-node--identity-yellow .person-avatar",
    );
    expect(tongpinTheme).toContain(
      ".relationship-theme--tongpin .person-node--identity-blue .person-avatar",
    );
    expect(tongpinTheme).toContain(
      ".relationship-theme--tongpin .person-node--identity-yellow .person-avatar--photo",
    );
    expect(relationshipStyles).not.toContain(
      ".person-node--identity-yellow .person-avatar",
    );
  });

  it("does not refit the viewport for color, gender, or other profile-only edits", () => {
    expect(relationshipApp).toContain("graphTopologySignature");
    expect(relationshipApp).toContain("hierarchyFromTopologySignature");
    const fitEffect = relationshipApp.match(
      /useEffect\(\(\) => \{\n    if \(!flowInstance\)[\s\S]*?flowInstance\.fitView\([\s\S]*?\n  \}, \[([^\]]+)\]\);/,
    );
    expect(fitEffect?.[1]).toContain("hierarchy");
    expect(fitEffect?.[1]).toContain("layoutPositions");
    expect(fitEffect?.[1]).toContain("treeVisibleIds");
    expect(fitEffect?.[1]).not.toContain("graphPeople");
    expect(fitEffect?.[1]).not.toContain("graphColorSemantics");
    expect(fitEffect?.[1]).not.toContain("selectedId");
  });

  it("routes tree branches from a shared center-side trunk and hides expanded counts", () => {
    expect(relationshipApp).toContain('type: kind === "primary" ? "customerTree"');
    expect(relationshipApp).toContain('? "source-right"');
    expect(relationshipApp).toContain('? "source-bottom"');
    expect(customerTreeEdge).toContain('layout === "pyramid"');
    expect(customerTreeEdge).toContain("const branchY");
    expect(customerTreeEdge).toContain("trunkPath");
    expect(customerTreeEdge).toContain("customerPath");
    expect(personNode).toContain('!data.isExpanded ? <span>{data.hiddenDescendantCount}</span> : null');
  });

  it("locks uploaded avatars to a square crop before applying the circle mask", () => {
    expect(relationshipStyles).toContain("--person-avatar-size: 52px");
    expect(relationshipStyles).toContain("aspect-ratio: 1 / 1");
    expect(relationshipStyles).toContain("flex: 0 0 var(--person-avatar-size)");
    expect(relationshipStyles).toContain("object-fit: cover");
  });

  it("removes the offset shadow only when a real uploaded avatar is visible", () => {
    expect(personNode).toContain('hasVisibleAvatar ? " person-avatar--photo" : ""');
    expect(relationshipStyles).toContain(".person-avatar.person-avatar--photo");
    expect(tongpinTheme).toContain(".person-avatar.person-avatar--photo");
    expect(tongpinTheme).toContain("box-shadow: none");
  });

  it("asks before replacing an existing primary customer connection", () => {
    expect(relationshipApp).toContain("setPendingRelink");
    expect(relationshipApp).toContain("原有主连接会取消");
    expect(relationshipApp).toContain('confirmLabel="确认调整"');
  });
});
