# 首课 Worker

运行 npm run build，使用 npm install --prefix worker 安装固定版本的 Wrangler。Node 24 可运行 npm --prefix worker test。根目录的 wrangler.jsonc 为 Workers Static Assets、同源 /api/* 与 SQLite Durable Object 入口。env staging 对应 blockcraft-first-lesson-staging，单独的模拟账本命名空间，默认提供离线课。构建检查使用 worker/node_modules/.bin/wrangler deploy --dry-run --env staging。实际部署由集成负责人执行。

## 本地课堂联调

在仓库根目录运行 node worker/local.mjs --port 8791，以 127.0.0.1 打开预览。模拟入场码为 DEMO-GROUP-01 至 DEMO-GROUP-12。该启动器只在本机运行，始终使用 simulation。离线验收可用 --fault timeout、rate-limit、invalid-output 或 provider-error，使用 --group-limit、--account-limit 设定模拟调用上限。--state 可指向专用测试目录以重启保留账本；重启后以组码重新登录。--assets 可指定已构建的 dist。默认新建临时模拟账本和临时签名密钥。

POST /api/class/session 只接收 code，设置三小时签名 Cookie。同组会话查询 /api/mochi/requests/:id。每次操作在唯一账户对象内同时检查账户、班级和组的金额、次数。额度占用以整数纳元计，未知结果占满预留，不重试。模拟登记与结算使用虚构 usage，mode 及 UI 来源会显式标识。GET /api/teacher/ledger 输出请求编号、模型、usage、预留/估算、开始与结束毫秒时间，仅响应教师 bearer。POST /api/teacher/revoke 接收 groupId，使该组现有会话和入场码在该班级失效。模拟本地教师 bearer 为 classroom-simulation-operator。

## 预发布及正式记账

预发布使用 env staging。若启用模拟，设置 MODE=simulation、SIM_CALLS（不超过 100）、CLASS_ID、CLASS_CALLS、GROUP_CALLS、CLASS_NANO、GROUP_NANO。通过环境 secrets 配置 SESSION_SECRET（至少 32 字符）、TEACHER_SECRET（至少 24 字符）及 GROUP_HASHES（高熵入场码 SHA-256 小写十六进制映射到组 ID 的 JSON）；不在命令行或版本库写入课堂密钥。模拟环境不配置供应商凭据。

独立试课账本按负责人核准的拨款文件初始化。独立拨款与迁移是两种互斥的初始化方式。本预发布 ACCOUNT_KIND=simulation，在程序内无法路由到 live 账本或供应商。新账户就绪前保持离线或模拟。真实联测必须位于授权的唯一命名空间，配置 ACCOUNT_KIND=live。服务器接收运营负责人核对后的 APPROVED_GRANT（Secret），含 receipt（授权交接单 SHA-256）、priorCalls、priorNano、maxCalls、maxNano；金额均为 nano-CNY。教师使用鉴权 POST /api/teacher/provision 提交同一份完整交接授权，服务端逐字段匹配。启动和重启均不会初始化真实账户；重复交接仅允许相同单据和相同额度。

- 用户确认了独立拨款后设 GRANT_KIND=independent，使用专属新命名空间，priorCalls 和 priorNano 必须均为 0；上限按该拨款文件填写。旧授权的历史、余额和凭据留在其原账户。
- 只有用户另行选择迁移旧授权时才设 GRANT_KIND=migration。先暂停原写入入口，保存关闭证据、最终历史和未知费用预留。核对后将累计调用和保守金额作为 priorCalls/priorNano；现有旧授权上限 100 次、5,000,000,000 纳元。
- 当前实现支持标准版 kimi-k3.1-pro 和 deepseek-flash 的人民币价目。若新 API 的供应商、实际模型或币种不同，需要替换适配器、usage 映射、估价及其验收后再开启真实联测。只有实际选择此 DeepSeek 适配器时才向该环境配置 DEEPSEEK_API_KEY Secret 和有效 PRICE_WINDOW。正式域名与部署操作归集成负责人。


Kimi 国内 API 使用 MOONSHOT_API_KEY 作为 Worker Secret。PRICE_WINDOW 的 model 和 version 均为 kimi-k3.1-pro，tier 为 standard-5m，start/end 是 Unix 毫秒。Kimi 路由固定到 api.moonshot.cn，拒绝重定向。K3.1 使用 low 推理、JSON Object 输出和 5 分钟隐式缓存。业务输入上界 2048 token，输出及推理合计最多 1024 token，出站超时 28 秒。窗口最长 24 小时，距窗口结束 29 秒停止准入。单次预留最高人民币 0.096256 元。缓存命中、5 分钟写入、其余普通输入和输出按每百万 token 1.30、13、13、68 元分别计费。推理已含在输出内。估算以供应商最终账单为准。教师账本每笔保存价目快照、请求类型、项目版本和供应商用量数字，不保存推理正文。账户或班级容量不足时状态接口返回 available=false，同组仍可回查先前的结果。[官方协议](https://platform.kimi.com/docs/api/chat) · [人民币费用及计价公式](https://www.kimi.com/resources/model-api)

DeepSeek 的 PRICE_WINDOW 为 JSON，字段为 model=deepseek-flash、version=DeepSeek-V4.1-Flash-1017、tier=peak 或 offpeak、start/end 为 Unix 毫秒。该窗口由负责人按人民币官网价格、时区、实际模型与单个有效费率时段设置，最长 24 小时，结束前 16 秒停止新请求。若预发布与正式使用同一真实额度，必须绑定同一个 live 账户对象；预发布模拟配置不会映射真实账户。新版模型或价目需更新并验证适配器。单次预留按输入 2048、输出 192、峰时未命中单价计算；usage 合法后按所选时段的命中、未命中和输出费率估算，供应商流水作为最终结算证据。模型输出仅在服务端课堂候选集合内选择，校验失败照实际有效 usage 结算。上游 429、超时或不可判定响应保留预留。

关闭实时入口时只将 MODE 改为 offline，保留 CLASS_ID、命名空间、ACCOUNT_KIND、会话密钥及账本。新请求进入课内提示，已受理请求可用原会话查询。采用旧版本回滚时应保留已使用 SQLite 表和合约；已预留未知结果交由负责人核实。教师账本不返回组码、私钥、学生自由文本或供应商响应正文。

参考 [Workers 静态路由](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/)、[SQLite Durable Object](https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/)、[DeepSeek 人民币价目](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)及 [Chat Completions](https://api-docs.deepseek.com/api/create-chat-completion/)。

在独立的模拟负载测试版本可设置 SIMULATION_RUN，给本次 12 组演练分配单独的 SQLite 模拟对象。常规试用版本留空以保持已有组码和账本。真实账户仅绑定固定对象名。

## 自由搭建真实课堂

独立环境名称为 classroom，Worker 名为 blockcraft-kimi-classroom。2026-12-06 的授权单见 [kimi-classroom-grant.json](../docs/first-lesson/kimi-classroom-grant.json)。此环境独立记账，已初始化。部署 UI 更新时沿用相同环境、账户对象、Secret 和班级名。仓库中的 MODE 默认 offline，维护者启用 live 时需提供经核价的有效 PRICE_WINDOW。续价格窗口沿用已有累计次数和金额。账本已开立，无需再次 provision。课堂入口查询参数为 edition=learn、lesson=lost-found-v1、mode=studio。

作品建议请求只包含积木类型、表单字段数量、自定义字段数量及预设线索 ID。Kimi 按当下结构选出一项可实施的试用动作。学生的自由字段名、表单值和同伴资料留在浏览器。真实回执为 live-mochi；模拟和降级来源各有独立标识。
