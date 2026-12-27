/**
 * DSH Web half of the Cindy Host bundle: the 「Cindy 手机连接」 page in Settings.
 *
 * The page is a `settings.section` contribution, not a `settings.plugin.item`
 * card: it carries a connection switch, a Cindy sign-in flow and a device list,
 * and the shell's section slot is exactly the seat for "a feature owns its own
 * settings page" (`dsh-client-ui-settings` slot contract) — adding it required
 * no change to the shell.
 *
 * Hand-written as a Cordis client bundle because this package is distributed
 * outside the DSH repository and has no build step. The envelope below is the
 * one `dsh-client-modules` serves and `@deepseek-ai/dsh-client-ui-settings-general`
 * itself uses: a `window.__ModuleLoader__.load({ id, factory })` registration
 * whose factory returns a CommonJS-shaped module exporting `apply` and `inject`.
 *
 * Everything this page draws comes from the Host: the switch is a settings
 * write, and the connection state is whatever `GET /api/dsh-cindy-host/status`
 * last answered. The page never infers a connection from its own clicks.
 */
window.__ModuleLoader__.load({
  id: "dsh-cindy-host",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const react = require("react");
    const h = react.createElement;

    /** Settings namespace this card owns; the slot is keyed by it. */
    const NAMESPACE = "dsh-cindy-host";
    /** Host API prefix registered by `src/host-routes.js`. */
    const API = "/api/dsh-cindy-host";
    /** How often the card re-reads Host status while mounted. */
    const POLL_MS = 1500;

    let ZH = !String((typeof navigator !== "undefined" && navigator.language) || "zh").toLowerCase().startsWith("en");

    const messagesFor = (zh) => zh
      ? {
          title: "Cindy 手机连接",
          description: "让 Cindy 手机客户端连上这台 DSH Host。",
          switchLabel: "连接手机",
          switchHint: "打开后本机登录 Cindy 并接入 DeviceLink，手机即可在设备列表中找到这台 Host。",
          switchDisabled: "手机连接已关闭；打开开关后才能连接。",
          signedIn: "已登录 Cindy",
          statusLoading: "正在读取连接状态…",
          stateDisconnected: "未连接",
          stateAuthenticating: "登录中",
          stateConnecting: "正在重连",
          stateWaiting: "等待手机连接",
          stateConnected: "已连接",
          stateFailed: "连接失败",
          reconnect: "重新连接",
          loginTitle: "登录 Cindy",
          loginHint: "选择手机上使用的账号区域。国内版和国际版账号不互通。",
          kindPhone: "手机号",
          kindEmail: "邮箱",
          identifierPhone: "手机号",
          identifierEmail: "邮箱地址",
          code: "验证码",
          sendCode: "获取验证码",
          sending: "发送中…",
          codeSent: "验证码已发送",
          signIn: "登录",
          signingIn: "登录中…",
          logout: "退出登录",
          devices: "账号设备",
          deviceOffline: "离线",
          deviceOnline: "在线",
          unknownPlatform: "未知平台",
          hostDevice: "本机设备",
          hostAppVersion: "Cindy 握手身份",
          hostPluginVersion: "插件版本",
          hostName: "主机名称",
          hostNameHint: "用于 Cindy 设备列表，最多 64 个字符，不影响系统计算机名或设备连接。",
          saveName: "保存名称",
          savingName: "保存中…",
          nameSaved: "主机名称已保存到本机。",
          nameSaveFailed: "保存失败，请重试",
          nameInvalid: "请输入 1–64 个字符，不能包含换行或控制字符",
          nameSyncPending: "连接 Cindy 后会同步名称。",
          nameSyncing: "正在同步到 Cindy…",
          nameSynced: "名称已同步到 Cindy。",
          nameSyncFailed: "本机名称已保存，但 Cindy 同步失败；请检查网络或登录状态，重新开关连接后重试。",
          noDevices: "还没有手机连上这台 Host。",
          unavailable: "Cindy Host 设置命名空间不可用，请确认插件已在本机加载。",
          statusUnavailable: "读取 Host 状态失败，正在重试…",
          selectAccount: "请选择要登录的账户",
        }
      : {
          title: "Cindy Phone Link",
          description: "Let the Cindy mobile app connect to this DSH Host.",
          switchLabel: "Connect phone",
          switchHint: "Signs this Host in to Cindy and joins DeviceLink so the phone can find it.",
          switchDisabled: "Phone connection is disabled; turn on the switch to connect.",
          signedIn: "Signed in to Cindy",
          statusLoading: "Checking connection status…",
          stateDisconnected: "Not connected",
          stateAuthenticating: "Signing in",
          stateConnecting: "Reconnecting",
          stateWaiting: "Waiting for phone",
          stateConnected: "Connected",
          stateFailed: "Connection failed",
          reconnect: "Reconnect",
          loginTitle: "Sign in to Cindy",
          loginHint: "Choose the region you use on your phone. Mainland China and Global accounts are separate.",
          kindPhone: "Phone",
          kindEmail: "Email",
          identifierPhone: "Phone number",
          identifierEmail: "Email address",
          code: "Verification code",
          sendCode: "Send code",
          sending: "Sending…",
          codeSent: "Verification code sent",
          signIn: "Sign in",
          signingIn: "Signing in…",
          logout: "Sign out",
          devices: "Account devices",
          deviceOffline: "offline",
          deviceOnline: "online",
          unknownPlatform: "unknown platform",
          hostDevice: "This Host",
          hostAppVersion: "Cindy handshake identity",
          hostPluginVersion: "plugin",
          hostName: "Host name",
          hostNameHint: "Shown in Cindy. Up to 64 characters; does not change your computer name or device identity.",
          saveName: "Save name",
          savingName: "Saving…",
          nameSaved: "Host name saved locally.",
          nameSaveFailed: "Could not save. Please try again.",
          nameInvalid: "Enter 1–64 characters without line breaks or control characters.",
          nameSyncPending: "The name will sync when connected to Cindy.",
          nameSyncing: "Syncing to Cindy…",
          nameSynced: "Name synced to Cindy.",
          nameSyncFailed: "Saved locally, but Cindy sync failed. Check your network or sign-in, then turn the connection off and on to retry.",
          noDevices: "No phone has reached this Host yet.",
          unavailable: "The Cindy Host settings namespace is unavailable on this deployment.",
          statusUnavailable: "Reading Host status failed; retrying…",
          selectAccount: "Choose the account to sign in with",
        };
    const TEXT = messagesFor(ZH);

    /** Color for one connection state. */
    function stateColor(state) {
      switch (state) {
        case "connected":
          return "var(--dsw-alias-state-success-primary, #3fb950)";
        case "failed":
          return "var(--dsw-alias-state-error-primary, #e5534b)";
        case "connecting":
        case "waiting":
          return "var(--dsw-alias-state-warn-primary, #d29922)";
        default:
          return "var(--dsw-alias-label-tertiary, #8b949e)";
      }
    }

    function stateText(state, fallback) {
      switch (state) {
        case "disconnected":
          return TEXT.stateDisconnected;
        case "authenticating":
          return TEXT.stateAuthenticating;
        // A lost connection is retried automatically; showing it as a *failure* is what
        // made the phone's owner think the Host was gone and reach for the reconnect
        // button. This state is the honest middle ground (`host-reconnect.js`).
        case "connecting":
          return TEXT.stateConnecting;
        case "waiting":
          return TEXT.stateWaiting;
        case "connected":
          return TEXT.stateConnected;
        case "failed":
          return TEXT.stateFailed;
        default:
          return fallback || TEXT.stateDisconnected;
      }
    }

    function platformText(platform) {
      if (typeof platform !== "string" || platform === "") return TEXT.unknownPlatform;
      if (platform === "android") return "Android";
      if (platform === "ios") return "iOS";
      if (platform === "darwin") return "macOS";
      if (platform === "win32") return "Windows";
      if (platform === "linux") return "Linux";
      return platform;
    }

    /**
     * Derive everything the page draws from the two inputs it is allowed to trust:
     * the Host status and the settings snapshot. Pure, so the markup rules are
     * testable without a browser.
     * @param status - last status the Host answered, or null before the first poll.
     * @param snapshot - the {@link settingsSnapshot} the page last built.
     * @returns the view model the page renders.
     */
    function resolveCardView(status, snapshot) {
      const value = (snapshot && snapshot.value) || {};
      const login = (status && status.login) || { authenticated: false, required: false };
      const switchOn = value.transportEnabled === true || value.remoteControlEnabled === true;
      // Preserve optional sign-in while explicitly off, but never treat a
      // pending status, session restore or locked store as a request to sign in.
      const offlineSignIn = snapshot?.status === "ready" && !switchOn && status?.state === "disconnected" && status.login?.authenticated === false;
      return {
        switchOn,
        writable: !!snapshot && snapshot.status === "ready" && snapshot.writable !== false,
        unavailable: !!snapshot && snapshot.status === "unavailable",
        state: status ? status.state : "disconnected",
        stateLabel: status ? stateText(status.state, status.stateLabel) : TEXT.statusLoading,
        message: (status && status.message) || null,
        devices: status && Array.isArray(status.devices) ? status.devices : [],
        login,
        host: (status && status.host) || null,
        pluginVersion: (status && status.pluginVersion) || null,
        deviceName: typeof value.deviceName === "string" && value.deviceName.trim() ? value.deviceName.trim() : "DSH Host",
        showLogin: login.authenticated !== true && (login.required === true || offlineSignIn),
        showReconnect: (status ? status.state : "disconnected") === "failed" && login.required !== true && !status?.deviceRecovery?.required,
        showRejoin: status?.deviceRecovery?.required === true,
        rejoining: status?.deviceRecovery?.rejoining === true,
        recoveryError: status?.deviceRecovery?.lastError || null,
      };
    }

    /**
     * Move the phone switch through the settings controller.
     *
     * Both spellings move together: `transportEnabled` is the card's own field,
     * `remoteControlEnabled` is what a hand-edited document or the CLI path uses
     * for the same intent. The Host reads the union, so leaving one behind would
     * make the switch disagree with the socket.
     *
     * The controller comes from {@link resolveSettingsController}: it is a
     * `settingsScope` scope on 0.1.x and a `configForms` controller on 0.2, and both
     * expose `set(field, value)` over the same Host settings document. Prefer
     * `mutate(ops)` when available so both flags commit atomically.
     * @param scope - the bound settings controller for this namespace.
     * @param next - the requested switch position.
     */
    async function writeSwitch(scope, next) {
      const fields = ["transportEnabled", "remoteControlEnabled"];
      if (typeof scope.mutate === "function") {
        const accepted = await scope.mutate(fields.map((field) => ({ op: "set", path: [field], value: next })));
        if (accepted === false) throw new Error("Settings write rejected");
        return;
      }
      // Older scopes return void on success; only an explicit false is rejection.
      for (const field of fields) {
        if (await scope.set(field, next) === false) throw new Error("Settings write rejected");
      }
    }

    /** Read a real status snapshot; API failures must not become 'disconnected'. */
    async function readStatus() {
      const response = await fetch(API + "/status", { headers: { accept: "application/json" } });
      if (!response.ok) throw new Error(TEXT.statusUnavailable);
      const body = await response.json();
      if (!body || body.ok === false || !body.status || typeof body.status !== "object" ||
          Array.isArray(body.status) || typeof body.status.state !== "string" || !body.status.state) {
        throw new Error(TEXT.statusUnavailable);
      }
      return body.status;
    }

    /** Only expose a small recognizable fragment of the authenticated identifier. */
    function maskIdentifier(identifier) {
      if (typeof identifier !== "string" || !identifier.trim()) return null;
      const value = identifier.trim();
      const at = value.indexOf("@");
      if (at > 0) return value[0] + "***@" + value.slice(at + 1);
      return value.length > 4 ? "***" + value.slice(-4) : "***";
    }

    function validHostName(value) {
      return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 64 && !/[\u0000-\u001f\u007f-\u009f]/.test(value);
    }

    async function writeHostName(scope, value) {
      if (!validHostName(value)) throw new Error(TEXT.nameInvalid);
      if (await scope.set("deviceName", value.trim()) === false) throw new Error(TEXT.nameSaveFailed);
    }

    /** POST JSON to the Host API and always resolve to a parsed body. */
    async function postJson(path, body) {
      const response = await fetch(API + path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body === undefined ? {} : body),
      });
      try {
        return await response.json();
      } catch {
        return { ok: false, message: "Cindy Host 返回了无效响应" };
      }
    }

    const styles = {
      // A settings page fills the panel's content column, so it draws no card
      // chrome of its own — only the column layout.
      page: {
        display: "flex",
        flexDirection: "column",
        gap: "16px",
      },
      header: { display: "flex", flexDirection: "column", gap: "2px" },
      title: { fontSize: "14px", fontWeight: 600, color: "var(--dsw-alias-label-primary, #e6edf3)", lineHeight: 1.5 },
      description: { fontSize: "12px", color: "var(--dsw-alias-label-tertiary, #8b949e)", lineHeight: 1.5, margin: 0 },
      row: { display: "flex", alignItems: "center", gap: "10px" },
      rowText: { display: "flex", flexDirection: "column", gap: "2px", minWidth: 0, flex: 1 },
      label: { fontSize: "13px", fontWeight: 500, color: "var(--dsw-alias-label-primary, #e6edf3)" },
      hint: { fontSize: "12px", color: "var(--dsw-alias-label-tertiary, #8b949e)", lineHeight: 1.5 },
      statusRow: { display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "var(--dsw-alias-label-secondary, #9da7b3)" },
      dot: { width: "8px", height: "8px", borderRadius: "50%", flexShrink: 0 },
      form: { display: "flex", flexDirection: "column", gap: "8px", borderTop: "0.5px solid var(--dsw-alias-border-l2, #30363d)", paddingTop: "12px" },
      field: { display: "flex", flexDirection: "column", gap: "4px" },
      input: {
        height: "32px",
        borderRadius: "8px",
        border: "0.5px solid var(--dsw-alias-border-l4, #484f58)",
        background: "var(--dsw-alias-bg-layer-3, #161b22)",
        color: "var(--dsw-alias-label-primary, #e6edf3)",
        padding: "0 10px",
        fontSize: "13px",
        fontFamily: "inherit",
      },
      buttonGhost: {
        height: "30px",
        borderRadius: "8px",
        border: "0.5px solid var(--dsw-alias-border-l4, #484f58)",
        background: "transparent",
        color: "var(--dsw-alias-label-secondary, #9da7b3)",
        fontSize: "12px",
        fontFamily: "inherit",
        cursor: "pointer",
        padding: "0 10px",
      },
      error: { fontSize: "12px", color: "var(--dsw-alias-state-error-primary, #e5534b)", margin: 0 },
      ok: { fontSize: "12px", color: "var(--dsw-alias-state-success-primary, #3fb950)", margin: 0 },
      deviceList: { display: "flex", flexDirection: "column", gap: "6px", borderTop: "0.5px solid var(--dsw-alias-border-l2, #30363d)", paddingTop: "12px" },
      device: { display: "flex", flexDirection: "column", gap: "2px" },
      deviceName: { fontSize: "13px", color: "var(--dsw-alias-label-primary, #e6edf3)" },
      deviceMeta: { fontSize: "11px", color: "var(--dsw-alias-label-tertiary, #8b949e)", fontFamily: "var(--dsw-font-markdown-code-font-family, monospace)" },
    };

    /** A checkbox rendered as a small switch; the platform has no shared one here. */
    function Switch({ checked, disabled, onChange, label }) {
      return h(
        "button",
        {
          type: "button",
          role: "switch",
          "aria-checked": checked ? "true" : "false",
          "aria-label": label,
          disabled: disabled === true,
          onClick: () => onChange(!checked),
          style: {
            width: "36px",
            height: "20px",
            borderRadius: "10px",
            border: "none",
            padding: 0,
            cursor: disabled ? "default" : "pointer",
            background: checked ? "var(--dsw-alias-brand-primary, #2f81f7)" : "var(--dsw-alias-border-l4, #484f58)",
            position: "relative",
            flexShrink: 0,
            opacity: disabled ? 0.6 : 1,
            transition: "background 120ms ease",
          },
        },
        h("span", {
          "aria-hidden": "true",
          style: {
            position: "absolute",
            top: "2px",
            left: checked ? "18px" : "2px",
            width: "16px",
            height: "16px",
            borderRadius: "50%",
            background: "var(--dsw-alias-label-primary-foreground, #ffffff)",
            transition: "left 120ms ease",
          },
        }),
      );
    }

    const tr = (zh, en) => ZH ? zh : en;
    function loginError(code) {
      const messages = {
        LOGIN_BUSY: tr("其他页面正在登录。可以回到原页面继续，或在这里重新开始。", "Sign-in is in progress on another page. Continue there or restart here."),
        INVALID_IDENTIFIER: tr("请检查手机号或邮箱地址的格式。", "Check your phone number or email address."),
        INVALID_ORGANIZATION: tr("请输入组织 ID、简称或域名，不要包含空格或网址前缀。", "Enter an organization ID, slug or domain without spaces or a URL prefix."),
        INVALID_CODE: tr("验证码不正确，请重新输入。", "Incorrect code. Try again."),
        LOGIN_METHOD_DISABLED: tr("此登录方式不可用，请选择其他方式。", "This method is unavailable. Choose another one."),
        LOGIN_STEP_CHANGED: tr("登录步骤已更新，请重试当前操作。", "The login step changed. Retry the current action."),
        LOGIN_SUPERSEDED: tr("这次登录已取消或被替换，请重新开始。", "This sign-in was cancelled or replaced. Start again."),
        ORG_REALM_UNAVAILABLE: tr("无法完整确认企业所在区域，请检查国内/国际网络后重试。", "Cannot verify both regions. Check connectivity and retry."),
        ORG_REALM_AMBIGUOUS: tr("两个区域都有同名企业，不能自动选择，请联系管理员。", "The organization exists in both regions. Contact its administrator."),
        ORG_SSO_NOT_FOUND: tr("未找到已启用 SSO 的企业，请检查组织 ID 或域名。", "No SSO-enabled organization found. Check its ID or domain."),
        INVALID_CAPTCHA_RESULT: tr("请粘贴官方验证页成功后的完整地址栏链接。", "Paste the complete successful verification URL from the official page."),
        LOGIN_COMMITTING: tr("登录正在安全保存，请等待完成。", "Sign-in is being saved securely. Please wait."),
        REQUEST_TIMEOUT: tr("登录请求已超时，请重新开始。", "Sign-in timed out. Please start again."),
        LOGIN_EXPIRED: tr("这次登录已过期，请重新开始。", "This sign-in expired. Please start again."),
      };
      return messages[code] || tr("登录未完成，请检查输入或网络后重试", "Sign-in did not complete. Check your input or network and retry") + (code && /^[A-Z0-9_]{1,80}$/.test(code) ? " (" + code + ")" : "");
    }
    function safeLoginUrl(value, region) {
      try {
        const url = new URL(value);
        const domain = region === "global" ? "cindy.app" : "cindy.com.cn";
        return url.protocol === "https:" && !url.username && !url.password && !url.port &&
          (url.hostname === domain || url.hostname.endsWith("." + domain)) ? url.href : null;
      } catch { return null; }
    }
    // Mounted only with the settings panel. Adapt to the settings column, not the window.
    const loginCss = `
      .cindy-auth {
        --ink: var(--dsw-alias-label-primary); --muted: var(--dsw-alias-label-secondary);
        --line: var(--dsw-alias-border-l2); --accent: var(--dsw-alias-brand-primary);
        --paper: var(--dsw-alias-bg-layer-1); --tint: color-mix(in srgb, var(--accent) 10%, transparent);
        container: cindy-login / inline-size; color: var(--ink); font-size: 13px; line-height: 1.5;
        min-width: 0; overflow-wrap: anywhere; padding: 18px; border-radius: 14px;
        border: 1px solid var(--line); background: var(--paper);
      }
      .cindy-auth * { box-sizing: border-box; min-width: 0; }
      .cindy-auth :is(h3,p,form) { margin: 0; }
      .cindy-auth h3 { font: inherit; font-size: 15px; font-weight: 600; }
      .cindy-auth p, .cindy-auth small { color: var(--muted); font-size: 12px; }
      .cindy-auth svg { flex: none; }
      .cindy-auth .stack { display: grid; gap: 12px; grid-template-columns: minmax(0,1fr); }
      .cindy-auth .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .cindy-auth .spread { justify-content: space-between; }
      .cindy-auth header { display: flex; gap: 12px; align-items: center; margin-bottom: 16px; }
      .cindy-auth .mark { display: grid; place-items: center; width: 40px; height: 40px; flex: none;
        border-radius: 12px; color: var(--accent); background: var(--tint); }
      .cindy-auth .heading { flex: 1; }
      .cindy-auth .region { color: var(--muted); font-size: 12px; max-width: 35%; }
      .cindy-auth :is(button,a,input) { min-height: 38px; border: 1px solid var(--line); border-radius: 9px;
        background: transparent; color: inherit; padding: 8px 12px; font: inherit; line-height: 1.4; }
      .cindy-auth :is(button,a) { display: flex; justify-content: center; align-items: center; gap: 7px;
        text-decoration: none; white-space: normal; font-weight: 500; cursor: pointer; }
      .cindy-auth :is(button:enabled,a):hover { background: var(--tint); border-color: var(--accent); }
      .cindy-auth :is(button,a,input):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .cindy-auth :disabled { opacity: .55; cursor: not-allowed; }
      .cindy-auth .primary { background: var(--ink); color: var(--dsw-alias-bg-base); border-color: transparent; }
      .cindy-auth .primary:is(:enabled,a):hover { background: color-mix(in srgb, var(--ink) 86%, var(--paper)); border-color: transparent; }
      .cindy-auth .quiet { border-color: transparent; font-size: 12px; color: var(--muted); padding: 4px 6px; min-height: 28px; }
      .cindy-auth .choice { justify-content: space-between; text-align: start; padding: 11px 14px; }
      .cindy-auth .choice svg { color: var(--muted); }
      .cindy-auth .options { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,125px),1fr)); gap: 8px; }
      .cindy-auth .segments { display: flex; gap: 3px; padding: 3px; border-radius: 10px; background: var(--dsw-alias-bg-layer-2); }
      .cindy-auth .segments button { flex: 1; padding: 6px 4px; min-height: 32px; border-color: transparent; color: var(--muted); }
      .cindy-auth .segments [aria-pressed=true] { background: var(--paper); color: var(--ink); border-color: var(--line); font-weight: 600; }
      .cindy-auth .segments [aria-pressed=true] svg { color: var(--accent); }
      .cindy-auth label { display: grid; gap: 5px; font-size: 12px; font-weight: 500; }
      .cindy-auth input { width: 100%; font-size: 14px; font-weight: 400; background: var(--dsw-alias-bg-base); }
      .cindy-auth input::placeholder { color: var(--muted); }
      .cindy-auth input[autocomplete=one-time-code] { font-size: 18px; letter-spacing: .25em; font-variant-numeric: tabular-nums; }
      .cindy-auth .code-row { display: grid; gap: 6px; grid-template-columns: minmax(0,1fr) auto; align-items: end; }
      .cindy-auth .code-row button { min-height: 42px; padding-inline: 9px; font-size: 12px; }
      .cindy-auth .divider { display: flex; align-items: center; gap: 12px; font-size: 12px; color: var(--muted); }
      .cindy-auth .divider::before, .cindy-auth .divider::after { content: ''; flex: 1; height: 1px; background: var(--line); }
      .cindy-auth footer { margin-top: 12px; border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 8px; }
      .cindy-auth .alert { color: var(--dsw-alias-state-error-primary); margin-top: 12px; }
      .cindy-auth .alert + button { margin-top: 8px; }
      .cindy-auth progress { display: block; width: 100%; height: 4px; accent-color: var(--accent); }
      @container cindy-login (max-width: 330px) {
        .cindy-auth .segments button { font-size: 12px; }
        .cindy-auth .segments svg { display: none; }
        .cindy-auth header { gap: 8px; }
        .cindy-auth .mark { width: 32px; height: 32px; }
      }
    `;

    function loginIcon(name, size = 16) {
      const paths = {
        devices: 'M15 15H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v2M6 19h6m-3-4v4M16 8h5a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1m2 10h1',
        phone: 'M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1m4 17h2',
        email: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M3 7l9 6 9-6',
        org: 'M3 21h18M5 21V3h10v18m0-12h4v12M9 7h2m-2 4h2m-2 4h2',
        next: 'm9 6 6 6-6 6', external: 'M14 4h6v6M20 4 10 14M10 5H4v15h15v-6',
        swap: 'M4 8h16l-4-4m4 12H4l4 4',
      };
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: paths[name] }));
    }

    function providerIcon(id) {
      const shapes = {
        apple: 'M16.9 1c.1 2.7-2 5.1-4.6 5.2C12 3.8 14.4 1.2 16.9 1ZM20.5 8.6c-3.8 2.6-3.3 7.1.7 9-1 2.4-2.9 5.4-5 5.4-1.4 0-2.1-1-4.1-1s-2.8 1-4.2 1C5.2 23 2 16.7 2 12.8c0-4.2 2.7-6.6 5.8-6.6 1.8 0 3.2 1.1 4.3 1.1s3-1.2 4.6-1.1c1.7 0 3.1.9 3.8 2.4Z',
        google: 'M22 10H12v4h5.9a6.2 6.2 0 1 1-1.5-6.5l3-3A10.5 10.5 0 1 0 22 10Z',
        wechat: 'M9 3C4.5 3 1 6 1 9.6c0 2.1 1.2 4 3.2 5.2L3.4 18l3.5-2a10 10 0 0 0 2.4.3C8 11.9 12.1 8.1 17 8.4 16.3 5.3 13 3 9 3ZM5.2 8a1 1 0 1 0 2 0 1 1 0 1 0-2 0Zm5.6 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0ZM16.6 9.5c-3.6 0-6.5 2.4-6.5 5.5s2.9 5.5 6.5 5.5c.8 0 1.6-.1 2.3-.3l2.7 1.5-.7-2.6c1.4-1 2.2-2.4 2.2-4.1 0-3.1-2.9-5.5-6.5-5.5Zm-3.2 4.1a.85.85 0 1 0 1.7 0 .85.85 0 1 0-1.7 0Zm4.6 0a.85.85 0 1 0 1.7 0 .85.85 0 1 0-1.7 0Z',
      };
      return h("svg", { viewBox: "0 0 24 24", width: 17, height: 17, "aria-hidden": true, fill: "currentColor" },
        h("path", { d: shapes[id], fillRule: "evenodd" }));
    }

    /** Pure renderer. Attempt IDs/revisions are capabilities; all backend tickets stay off-page. */
    function LoginForm({ flow = null, fields = {}, onField = () => {}, onAction = () => {}, onStart = () => {}, busy = false, error = null, panelRef }) {
      const region = flow?.region || fields.region || "cn";
      const step = flow?.step;
      const disabled = busy || flow?.busy === true;
      const choosing = !flow || step === "cancelled" || step === "error";
      const finished = step === "completed" || step === "committing";
      const regionName = id => id === "global" ? tr("国际版", "Global") : tr("国内版", "Mainland China");
      const choice = (key, label, onClick) => h("button", { key, type: "button", className: "choice", disabled, onClick }, label, loginIcon("next"));
      const input = (name, label, mode, placeholder) => h("label", null, label,
        h("input", { value: fields[name] || "", inputMode: mode, placeholder, required: true,
          maxLength: name === "captchaResult" ? 12000 : name === "code" ? 100 : 254,
          autoComplete: name === "code" ? "one-time-code" : ["tel", "email"].includes(mode) ? mode : "off",
          spellCheck: false, autoCapitalize: "none", disabled, onChange: event => onField(name, event.target.value) }));
      const contact = (name, kind) => kind === "phone" ? input(name, TEXT.identifierPhone, "tel", tr("请输入手机号", "Enter your phone number"))
        : input(name, TEXT.identifierEmail, "email", "name@example.com");
      const form = (label, action, data, ...children) => {
        const off = disabled || Object.values(data).some(value => !value?.trim());
        return h("form", { className: "stack", onSubmit: event => {
          event.preventDefault();
          if (!off) onAction(action, data);
        } }, ...children, h("button", { className: "primary", type: "submit", disabled: off }, label));
      };
      const link = (value, label, primary) => {
        const href = safeLoginUrl(value, region);
        return href ? h("a", { href, className: primary ? "primary" : undefined, target: "_blank", rel: "noopener noreferrer", referrerPolicy: "no-referrer" }, label, loginIcon("external"))
          : h("p", { className: "alert", role: "alert" }, tr("官方链接不可用，请重新开始。", "Official link unavailable. Start again."));
      };
      let title = TEXT.loginTitle, hint, body;
      if (choosing) {
        hint = TEXT.loginHint;
        body = h("div", { className: "options", role: "group", "aria-label": tr("账号区域", "Account region") },
          ["cn", "global"].map(id => choice(id, regionName(id), () => onStart(id, false))));
      } else if (step === "identifier") {
        hint = tr("请用手机端的同一账号登录", "Use the same account as on your phone.");
        const providers = flow.providers || {};
        const kinds = ["phone", "email"].filter(id => providers[id]);
        kinds.push("org");
        const kind = kinds.includes(fields.kind) ? fields.kind : kinds[0];
        const labels = { phone: TEXT.kindPhone, email: TEXT.kindEmail, org: tr("企业 SSO", "SSO") };
        const social = { apple: tr("Apple 登录", "Apple"), google: tr("Google 登录", "Google"), wechat: tr("微信登录", "WeChat") };
        body = h(react.Fragment, null,
          kinds.length > 1 && h("div", { className: "segments", role: "group", "aria-label": tr("登录方式", "Sign-in method") },
            kinds.map(id => h("button", { type: "button", key: id, disabled, "aria-pressed": id === kind,
              onClick: () => { if (id !== kind) onField("kind", id); } }, loginIcon(id), labels[id]))),
          kind === "org" ? form(tr("企业 SSO 登录", "Continue with SSO"), "discover_org", { org: fields.org || "" },
            input("org", tr("组织 ID、简称或已验证域名", "Organization ID, slug or verified domain"), "text", "example.com"))
            : form(kind === "phone" ? TEXT.sendCode : tr("继续", "Continue"), kind === "phone" ? "request_code" : "discover_email",
              { kind, identifier: fields.identifier || "" }, contact("identifier", kind)),
          providers.social?.length > 0 && h(react.Fragment, null,
            h("div", { className: "divider" }, tr("其他登录方式", "Or sign in with")),
            h("div", { className: "options" }, providers.social.map(id => h("button", { type: "button", key: id, disabled,
              onClick: () => onAction("start_browser", { kind: "social", providerOrConnectionId: id }) }, providerIcon(id), social[id])))));
      } else if (step === "method-choice") {
        title = tr("选择登录方式", "Choose a sign-in method");
        body = (flow.methods || []).map(method => method.type === "sso"
          ? choice(method.connectionId, method.orgName + " · " + (method.connectionName || "SSO"),
            () => onAction("start_browser", { kind: "sso", providerOrConnectionId: method.connectionId }))
          : choice("email", tr("个人邮箱验证码", "Personal email code") + " · " + regionName(flow.initialRegion || region), () => onAction("personal_email")));
      } else if (step === "region-confirmation") {
        title = tr("确认切换区域", "Confirm region change");
        hint = tr("你的企业使用另一个账号区域。", "Your organization uses a different region.");
        body = form(tr("切换至", "Switch to ") + regionName(flow.targetRegion), "confirm_region", {});
      } else if (step === "browser") {
        title = tr("在浏览器中登录", "Continue in your browser");
        hint = tr("请在 5 分钟内完成授权。保留本页，登录结果会自动更新。", "Authorize within 5 minutes. Keep this page open for the result.");
        body = link(flow.authorizationUrl, tr("打开 Cindy 官方登录页", "Open Cindy sign-in"), true);
      } else if (step === "account-selection") {
        title = TEXT.selectAccount;
        body = (flow.accounts || []).map(account => choice(account.id, (account.displayName || account.id) + (account.orgName ? " · " + account.orgName : ""),
          () => onAction("select_account", { accountId: account.id })));
      } else if (step === "captcha") {
        title = tr("完成人机验证", "Verify you’re human");
        hint = tr("本页无法自动读取验证结果。请复制成功页的完整地址，切勿分享。", "We can’t read the result automatically. Copy the full URL after verification. Don’t share it.");
        body = form(TEXT.sendCode, "captcha_complete", { resultUrl: fields.captchaResult || "" },
          link(flow.challengeUrl, tr("打开官方人机验证", "Open official verification")),
          input("captchaResult", tr("粘贴验证成功后的完整链接", "Paste the full verification URL"), "url", "https://…#cindy-captcha=ok.…"));
      } else if (["binding", "sso-verification", "verification-code"].includes(step)) {
        const binding = step === "binding", sso = step === "sso-verification";
        const sent = fields.deliveries > 0 || (!binding && !sso);
        const target = binding ? maskIdentifier(fields.binding) : flow.targetMasked;
        const request = binding ? "binding_request" : sso ? "sso_request" : "request_code";
        const data = binding ? { identifier: fields.binding || "" } : sso ? {} : { kind: flow.kind, identifier: fields.identifier || "" };
        title = binding ? tr("绑定联系方式", "Verify a contact") : sso ? tr("企业 SSO 额外验证", "Extra SSO verification") : tr("输入验证码", "Enter verification code");
        const delivery = fields.deliveries > 1 ? tr("验证码已重新发送", "Code resent") : TEXT.codeSent;
        hint = sent ? h("span", { role: "status", key: fields.deliveries }, delivery + (target ? " · " + target : ""))
          : binding ? tr("登录前需要先验证并绑定联系方式。", "Verify and bind a contact to continue.") : target;
        body = !sent ? form(TEXT.sendCode, request, data, binding && contact("binding", flow.bindType))
          : h(react.Fragment, null,
            form(binding ? tr("验证并绑定", "Verify and bind") : TEXT.signIn, binding ? "binding_verify" : sso ? "sso_verify" : "verify_code",
              { ...(binding ? data : {}), code: fields.code || "" },
              h("div", { className: "code-row" }, input("code", TEXT.code, "numeric"),
                h("button", { type: "button", disabled, onClick: () => onAction(request, data) }, tr("重新发送", "Resend")))),
            binding && h("button", { type: "button", className: "quiet", disabled, onClick: () => onField("deliveries", 0) }, tr("修改联系方式", "Edit contact")));
      } else {
        title = step === "completed" ? TEXT.signedIn : step === "committing" ? tr("正在安全保存登录…", "Saving sign-in securely…") : tr("请重新开始登录。", "Start sign-in again.");
      }
      const waiting = disabled || step === "browser" || step === "committing";
      const restartLabel = step !== "verification-code" ? tr("重新开始", "Start again")
        : flow.kind === "email" ? tr("更换邮箱", "Change email") : tr("更换手机号", "Change phone number");
      const feedback = choosing ? tr("正在加载登录方式…", "Loading sign-in options…") : step === "browser" ? tr("等待浏览器授权…", "Waiting for authorization…") : tr("正在处理…", "Working…");
      return h("section", { ref: panelRef, className: "cindy-auth", "aria-label": TEXT.loginTitle },
        h("style", null, loginCss),
        h("header", { "aria-live": "polite" }, h("span", { className: "mark" }, loginIcon("devices", 24)),
          h("div", { className: "heading" }, h("h3", null, title), hint && h("p", null, hint)),
          step === "identifier" ? h("button", { type: "button", className: "quiet region", onClick: () => onAction("cancel"),
            "aria-label": regionName(region) + tr("，返回选择区域", ", change region"), title: tr("返回选择区域", "Change region") }, regionName(region), loginIcon("swap", 14))
            : !choosing && h("span", { className: "region" }, regionName(region))),
        h("div", { className: "stack", "aria-busy": disabled }, body,
          waiting && h("div", { role: "status" }, h("small", null, feedback), h("progress", { "aria-label": feedback }))),
        (error || flow?.error) && h("p", { className: "alert", role: "alert" }, error || loginError(flow.error)),
        error === loginError("LOGIN_BUSY") && h("button", { type: "button", disabled, onClick: () => onStart(region, true) },
          tr("取消其他登录并重新开始", "Cancel other sign-in and restart") + " · " + regionName(region)),
        !choosing && !finished && step !== "identifier" && h("footer", { className: "row spread" },
          h("button", { type: "button", className: "quiet", onClick: () => onAction("cancel") }, tr("取消登录", "Cancel sign-in")),
          h("button", { type: "button", className: "quiet", disabled, onClick: () => onStart(region, false) }, restartLabel)));
    }
    function AuthLoginPanel({ onAuthenticated }) {
      const [flow, setFlow] = react.useState(null);
      const [fields, setFields] = react.useState({ region: "cn", kind: "phone" });
      const [busy, setBusy] = react.useState(false);
      const [error, setError] = react.useState(null);
      const panelRef = react.useRef(null);
      const state = react.useRef({ flow: null, generation: 0, alive: true, busy: false, polling: false });
      const apply = (result, generation, action) => {
        if (!state.current.alive || generation !== state.current.generation) return;
        const next = result.view;
        if (next && (!state.current.flow || next.attemptId !== state.current.flow.attemptId || next.revision >= state.current.flow.revision)) {
          const previous = state.current.flow; state.current.flow = next; setFlow(next);
          if (["completed", "cancelled", "error"].includes(next.step)) setFields({ region: next.region });
          else if (previous?.step !== next.step) setFields(value => ({ ...value, code: "", captchaResult: "", deliveries: next.step === "verification-code" ? 1 : 0 }));
          else if (result.ok && ["binding_request", "sso_request", "request_code"].includes(action)) {
            // Successful binding/SSO requests stay on the same controller step.
            setFields(value => ({ ...value, code: "", deliveries: value.deliveries + 1 }));
          }
          if (result.ok) setError(null);
          if (next.step === "completed" && previous?.step !== "completed") onAuthenticated?.();
        }
        if (result.code === "LOGIN_SUPERSEDED") {
          state.current.flow = null; setFlow(null); setFields({ region: next?.region || "cn" });
        }
        if (!result.ok) setError(loginError(result.code));
      };
      const act = async (action, data = {}) => {
        const read = action === "read";
        if (!read && action !== "cancel" && state.current.busy) return;
        if (read && state.current.polling) return;
        if (read) state.current.polling = true;
        else { state.current.busy = true; setBusy(true); setError(null); }
        const generation = action === "cancel" ? ++state.current.generation : state.current.generation;
        const current = state.current.flow;
        try { apply(await postJson("/login/flow", { action, attemptId: current?.attemptId, revision: current?.revision, ...data }), generation, action); }
        catch { if (state.current.alive && generation === state.current.generation) setError(tr("请求失败，请重试", "Request failed. Please retry.")); }
        finally { if (read) state.current.polling = false; else if (generation === state.current.generation) { state.current.busy = false; if (state.current.alive) setBusy(false); } }
      };
      const start = async (region, takeover) => {
        if (state.current.busy) return;
        const generation = ++state.current.generation; state.current.busy = true; setBusy(true); setError(null);
        try {
          const prior = state.current.flow;
          if (prior && !["completed", "cancelled", "error"].includes(prior.step)) {
            const cancelled = await postJson("/login/flow", { action: "cancel", attemptId: prior.attemptId });
            if (!cancelled.ok) { apply(cancelled, generation); return; }
          }
          if (!state.current.alive || generation !== state.current.generation) return;
          const kind = prior?.step === "verification-code" ? prior.kind : region === "cn" ? "phone" : "email";
          state.current.flow = null; setFlow(null); setFields({ region, kind });
          apply(await postJson("/login/flow", { action: "start", region, takeover }), generation);
        } catch { if (state.current.alive && generation === state.current.generation) setError(tr("读取登录方式失败，请检查网络后重试", "Cannot load sign-in options. Check your connection and retry.")); }
        finally { if (generation === state.current.generation) { state.current.busy = false; if (state.current.alive) setBusy(false); } }
      };
      react.useEffect(() => {
        state.current.alive = true;
        return () => {
          state.current.alive = false; state.current.generation++;
          const current = state.current.flow;
          if (current && !["completed", "cancelled", "error"].includes(current.step)) void postJson("/login/flow", { action: "cancel", attemptId: current.attemptId }).catch(() => {});
        };
      }, []);
      react.useEffect(() => {
        if (!flow || !["browser", "committing"].includes(flow.step)) return;
        const timer = setInterval(() => { void act("read"); }, POLL_MS);
        return () => clearInterval(timer);
      }, [flow?.attemptId, flow?.step]);
      react.useEffect(() => {
        if (!flow || flow.step === "committing" || flow.step === "completed") return;
        const panel = panelRef.current;
        const target = panel?.querySelector("a, input, .choice, .primary");
        target?.focus();
      }, [flow?.step, fields.deliveries]);
      const onField = (name, value) => {
        setError(null);
        setFields(old => ({ ...old, ...(name === "kind" ? { identifier: "" } : {}),
          ...(name === "deliveries" ? { code: "" } : {}), [name]: value }));
      };
      return h(LoginForm, { flow, fields, busy, error, panelRef, onField, onAction: act, onStart: start });
    }

    /** Keep an unsaved draft independent of status polling and settings snapshots. */
    function HostNameForm({ scope, value, writable, busy = false, sync }) {
      const [draft, setDraft] = react.useState(null);
      const [saving, setSaving] = react.useState(false);
      const [error, setError] = react.useState(null);
      const [saved, setSaved] = react.useState(false);
      const savingRef = react.useRef(false);
      const text = draft === null ? value : draft;
      const valid = validHostName(text);
      const disabled = !writable || busy || saving;
      const save = async (event) => {
        event.preventDefault();
        if (disabled || savingRef.current || !valid || text.trim() === value) return;
        savingRef.current = true;
        setSaving(true);
        setError(null);
        setSaved(false);
        try {
          await writeHostName(scope, text);
          setDraft(null);
          setSaved(true);
        } catch { setError(TEXT.nameSaveFailed); }
        finally { savingRef.current = false; setSaving(false); }
      };
      const syncText = sync?.name === value ? {
        pending: TEXT.nameSyncPending, syncing: TEXT.nameSyncing,
        synced: TEXT.nameSynced, failed: TEXT.nameSyncFailed,
      }[sync.state] : null;
      return h("form", { style: styles.form, onSubmit: save },
        h("label", { style: styles.field },
          h("span", { style: styles.label }, TEXT.hostName),
          h("input", { style: Object.assign({}, styles.input, { minWidth: 0 }),
            value: text, maxLength: 64, disabled,
            onChange: (event) => { setDraft(event.target.value); setSaved(false); setError(null); },
          }),
        ),
        h("span", { style: styles.hint }, TEXT.hostNameHint),
        draft !== null && !valid ? h("p", { style: styles.error, role: "alert" }, TEXT.nameInvalid) : null,
        h("button", { type: "submit", style: Object.assign({}, styles.buttonGhost, { alignSelf: "flex-start" }),
          disabled: disabled || !valid || text.trim() === value }, saving ? TEXT.savingName : TEXT.saveName),
        error ? h("p", { style: styles.error, role: "alert" }, error) : null,
        saved ? h("p", { style: styles.ok, role: "status" }, TEXT.nameSaved) : null,
        syncText ? h("p", { style: sync.state === "failed" ? styles.error : styles.hint, role: "status" }, syncText) : null,
      );
    }

    /** One device row: a name the user recognizes plus the id they can quote. */
    function DeviceRow({ device, onDelete, busy = false }) {
      const [confirming, setConfirming] = react.useState(false);
      const online = device.online === true;
      return h(
        "div",
        { style: styles.device },
        h("span", { style: styles.deviceName }, device.name || device.deviceId),
        h(
          "span",
          { style: styles.deviceMeta },
          (online ? TEXT.deviceOnline : TEXT.deviceOffline) + " · " + platformText(device.platform) + " · " + device.deviceId + (device.lastSeenAt ? " · " + device.lastSeenAt : ""),
        ),
        onDelete ? h("div", null,
          confirming && device.online === false ? h("div", null,
            h("span", { style: styles.hint }, "从账号中删除此设备？这会移除该设备记录，并非仅隐藏。"),
            h("button", { type: "button", disabled: busy, onClick: () => onDelete(device.deviceId) }, "确认删除"),
            h("button", { type: "button", disabled: busy, onClick: () => setConfirming(false) }, "取消"),
          ) : h("button", { type: "button", disabled: busy || device.online !== false, title: online ? "在线设备不能删除，请先断开" : "删除离线设备", onClick: () => setConfirming(true) }, "删除设备"),
        ) : null,
      );
    }

    /**
     * Build the settings page bound to one settings controller.
     * @param scope - the bound controller for this namespace (see {@link writeSwitch}).
     * @returns the React component the settings section renders.
     */
    function createCindySettingsPage(scope) {
      return function CindyHostSettingsPage() {
        const subscribe = react.useCallback((listener) => scope.subscribe(listener), [scope]);
        const getSnapshot = react.useCallback(() => scope.getSnapshot(), [scope]);
        const scopeSnapshot = react.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

        const [status, setStatus] = react.useState(null);
        const [statusError, setStatusError] = react.useState(false);
        const [refreshKey, setRefreshKey] = react.useState(0);
        const [busy, setBusy] = react.useState(false);
        const [error, setError] = react.useState(null);
        const [notice, setNotice] = react.useState(null);
        const actionBusy = react.useRef(false);
        const [rejoinPending, setRejoinPending] = react.useState(false);

        const refresh = react.useCallback(() => setRefreshKey((value) => value + 1), []);

        react.useEffect(() => {
          let alive = true;
          const tick = async () => {
            try {
              const nextStatus = await readStatus();
              if (!alive) return;
              setStatus(nextStatus);
              setStatusError(false);
            } catch {
              if (alive) setStatusError(true);
            }
          };
          void tick();
          const timer = setInterval(tick, POLL_MS);
          return () => {
            alive = false;
            clearInterval(timer);
          };
        }, [refreshKey]);

        const setSwitch = react.useCallback(
          async (next) => {
            setError(null);
            try {
              await writeSwitch(scope, next);
            } catch {
              setError("写入设置失败，请重试");
            }
            refresh();
          },
          [scope, refresh],
        );

        const guard = react.useCallback(async (work) => {
          if (actionBusy.current) return;
          actionBusy.current = true;
          setBusy(true);
          setError(null);
          try {
            await work();
          } catch {
            setError("请求失败，请重试");
          } finally {
            actionBusy.current = false;
            setBusy(false);
            refresh();
          }
        }, [refresh]);

        const onDeleteDevice = (deviceId) => guard(async () => {
          const result = await postJson("/devices/delete", { deviceId });
          if (!result.ok) { setError(result.message || "删除失败，请刷新重试"); return; }
          if (result.status) setStatus(result.status);
        });

        const onReconnect = () => guard(async () => {
          const result = await postJson("/reconnect", {});
          if (!result.ok) setError(result.message || "重新连接失败");
        });

        const onRejoin = () => guard(async () => {
          setRejoinPending(true);
          try {
            const result = await postJson("/rejoin", {});
            if (!result.ok) setError(result.message || tr("重新加入失败，请重试", "Could not rejoin; please try again"));
            if (result.status) setStatus(result.status);
          } finally { setRejoinPending(false); }
        });

        const onLogout = () => guard(async () => {
          const result = await postJson("/logout", {});
          if (!result.ok) setError(result.message || "退出登录失败");
        });

        const view = resolveCardView(status, scopeSnapshot);

        if (view.unavailable) {
          return h("div", { style: styles.page }, h("p", { style: styles.hint }, TEXT.unavailable));
        }

        return h(
          "div",
          { style: styles.page },
          h(
            "div",
            { style: styles.header },
            h("span", { style: styles.title }, TEXT.title),
            h("p", { style: styles.description }, TEXT.description),
          ),

          h(
            "div",
            { style: styles.row },
            h(
              "div",
              { style: styles.rowText },
              h("span", { style: styles.label }, TEXT.switchLabel),
              h("span", { style: styles.hint }, TEXT.switchHint),
            ),
            h(Switch, { checked: view.switchOn, disabled: !view.writable || busy, onChange: (next) => void setSwitch(next), label: TEXT.switchLabel }),
          ),

          scopeSnapshot.status === "ready" && !view.switchOn
            ? h("p", { style: styles.hint }, TEXT.switchDisabled)
            : null,

          statusError
            ? h("p", { role: "status", style: styles.hint }, TEXT.statusUnavailable)
            : h(
                "div",
                { style: styles.statusRow },
                h("span", { "aria-hidden": "true", style: Object.assign({}, styles.dot, { background: stateColor(view.state) }) }),
                h("span", null, view.stateLabel),
                view.message ? h("span", { style: styles.hint }, "· " + view.message) : null,
              ),

          view.login.authenticated === true
            ? h(
                "div",
                { style: { ...styles.row, flexWrap: "wrap", justifyContent: "space-between" } },
                h("span", { style: styles.hint }, TEXT.signedIn + (view.login.realm ? ' · ' + (view.login.realm === 'global' ? tr('国际版', 'Global') : tr('国内版', 'Mainland China')) : '') + (maskIdentifier(view.login.identifier) ? " · " + maskIdentifier(view.login.identifier) : "")),
                h("button", { type: "button", style: styles.buttonGhost, disabled: busy, onClick: onLogout }, TEXT.logout),
              )
            : null,

          view.showLogin ? h(AuthLoginPanel, { onAuthenticated: refresh }) : null,

          h(HostNameForm, { scope, value: view.deviceName, writable: view.writable, busy, sync: status && status.nameSync }),

          view.showRejoin ? h("div", null,
            h("p", { style: styles.hint }, tr("此设备已从账号移除。重新加入会恢复当前账号下的此设备，不会更换设备 ID。", "This device was removed. Rejoin restores this device to the current account without changing its ID.")),
            !view.switchOn ? h("p", { style: styles.hint }, tr("请先打开连接开关，再点击重新加入。", "Turn on the connection switch before rejoining.")) : null,
            !view.writable ? h("p", { style: styles.hint }, tr("当前设置只读，无法重新加入。", "These settings are read-only; rejoining is unavailable.")) : null,
            h("button", { type: "button", style: styles.buttonGhost, "aria-busy": rejoinPending || view.rejoining, disabled: busy || view.rejoining || !view.switchOn || !view.writable || statusError, onClick: onRejoin },
              rejoinPending || view.rejoining ? tr("正在重新加入…", "Rejoining…") : tr("重新加入此设备", "Rejoin this device")),
            view.recoveryError ? h("p", { role: "status", style: styles.error }, view.recoveryError) : null,
          ) : null,

          view.showReconnect
            ? h(
                "div",
                { style: { display: "flex", gap: "6px" } },
                h("button", { type: "button", style: styles.buttonGhost, disabled: busy, onClick: onReconnect }, TEXT.reconnect),
              )
            : null,

          error ? h("p", { style: styles.error }, error) : null,

          h(
            "div",
            { style: styles.deviceList },
            h("span", { style: styles.label }, TEXT.devices),
            view.devices.length > 0 ? view.devices.map((device) => h(DeviceRow, { key: device.deviceId, device, busy, onDelete: view.login.authenticated && device.deviceId !== view.host?.deviceId ? onDeleteDevice : null })) : h("span", { style: styles.hint }, TEXT.noDevices),
            view.host && view.host.deviceId
              ? h(
                  "span",
                  { style: styles.deviceMeta },
                  TEXT.hostDevice + ": " + (view.host.deviceName || "DSH Host") + " · " + view.host.deviceId + (view.host.appVersion ? " · " + TEXT.hostAppVersion + " " + view.host.appVersion : "") + (view.pluginVersion ? " · " + TEXT.hostPluginVersion + " " + view.pluginVersion : ""),
                )
              : null,
          ),
        );
      };
    }

    /**
     * Services this half needs a provider **for before it may activate**.
     *
     * `slots` only, and that is the whole fix: a module-level `inject` entry is a
     * *blocking* dependency, so listing a service the running DSH does not provide
     * keeps this half permanently pending — it never activates, and 0.2 reports the
     * entry as the reason it refuses to finish starting.
     *
     * It used to be `["slots", "settingsScope"]`, and the settings service changed
     * name between generations:
     *
     * - `0.1.5-rc.2` provides **`settingsScope`** (`dsh-client-ui-settings` client half
     *   `super(ctx, "settingsScope")`), whose `bind({ namespace })` returns a scope.
     * - `0.2.0-rc.2` removed it and provides **`configForms`** plus `settingsSchema`;
     *   `configForms.get(entryId)` returns the controller for one namespace, with the
     *   same `getSnapshot()` / `subscribe()` / `set(field, value)` face.
     *
     * Neither name may live here. {@link apply} resolves whichever one this deployment
     * has through a *non-blocking* `ctx.inject`, so an absent provider costs the
     * settings page and nothing else.
     */
    const inject = ["slots"];

    /** Nav position: general=0, models=10, plugins=15, agent-presets=20. */
    const SECTION_ORDER = 25;

    /**
     * Bind the settings page to whichever settings service this DSH generation
     * provides, without ever blocking this half's activation.
     *
     * Both candidate services are tried through `ctx.inject`, which only runs its
     * callback once the service exists and never holds the plugin pending. The two
     * names are mutually exclusive across the generations this bundle supports (0.1.x
     * ships `settingsScope`, 0.2 ships `configForms`), so the first one to arrive wins
     * and `bound` makes a second registration impossible even if a future deployment
     * shipped both.
     *
     * The page is registered on the plugin's own context rather than the provider's, so
     * it outlives a provider that appears and disappears; a controller that loses its
     * backing namespace reports `unavailable` through its own snapshot, which the page
     * already renders as an explanation instead of an empty switch.
     *
     * @param ctx - the plugin context that owns the `slots` service.
     */
    function bindSettingsPage(ctx) {
      let bound = false;
      const adopt = (scope) => {
        if (bound || scope === undefined || scope === null) return;
        bound = true;
        const Page = createCindySettingsPage(scope);
        // `slots.inject`, not a bare `slots.register`: the settings shell declares
        // `settings.section` when ui-settings-general activates, and this bundle
        // may activate before it does. Registering eagerly throws
        // `slot "settings.section" is not declared`; injecting defers the
        // registration until the declaring parent publishes the slot — which is
        // how the shipped sections (general/models/plugins) register too.
        //
        // A dedicated page rather than a `settings.plugin.item` card: this surface
        // owns a connection switch, a sign-in flow and a device list, which is a
        // page's worth of state, and the Plugins tab is for a plugin's preferences.
        ctx.slots.inject("settings.section", () =>
          ctx.slots.register(
            {
              name: "settings.section",
              // `id` is the section key the nav and `only` filtering use; it stays the
              // settings namespace so the page and its Host half name the same thing —
              // on 0.2 that string is also the profile entry id the host projects.
              id: NAMESPACE,
              order: SECTION_ORDER,
              // The shell reads this on every render, so it stays a fresh function
              // over the current locale rather than a frozen string.
              label: () => TEXT.title,
            },
            Page,
          ),
        );
      };

      // 0.2 and later. `get(entryId)` is the per-namespace controller.
      ctx.inject(["configForms"], (formsCtx) => {
        adopt(formsCtx.configForms?.get?.(NAMESPACE));
      });
      // 0.1.x. `bind({ namespace })` is the per-namespace scope.
      ctx.inject(["settingsScope"], (scopeCtx) => {
        adopt(scopeCtx.settingsScope?.bind?.({ namespace: NAMESPACE }));
      });
    }

    function apply(ctx) {
      const locale = ctx.get?.("locale");
      if (locale?.getLocale) ctx.effect(() => {
        const sync = () => {
          const active = locale.getLocale()?.active;
          if (typeof active !== "string") return;
          ZH = active.toLowerCase().startsWith("zh");
          Object.assign(TEXT, messagesFor(ZH));
        };
        sync();
        return locale.subscribe?.(sync);
      });
      bindSettingsPage(ctx);
    }

    exports.apply = apply;
    exports.inject = inject;
    // Test seam: the presentation helpers and sub-components, so the markup
    // rules can be rendered and asserted without a browser. Not part of the
    // plugin contract — the runner reads only `apply` and `inject`.
    exports.__internals = { TEXT, NAMESPACE, API, SECTION_ORDER, resolveCardView, bindSettingsPage, stateText, stateColor, platformText, writeSwitch, validHostName, writeHostName, HostNameForm, readStatus, maskIdentifier, Switch, LoginForm, AuthLoginPanel, safeLoginUrl, loginError, DeviceRow, createCindySettingsPage };
    return module.exports;
  },
});
