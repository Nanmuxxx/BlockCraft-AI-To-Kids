# BlockCraft AI 儿童课堂

[打开正式课堂](https://blockcraft-kimi-classroom.isack-club-2b72d.workers.dev/) · [课后校园招领处](https://blockcraft-kimi-classroom.isack-club-2b72d.workers.dev/?edition=learn&lesson=lost-found-v1&practice=choose)

孩子可以从两只相似的水杯出发，用积木设计登记表、清单和筛选，再搭建能登记多种失物的校园招领处。课堂作品保存在浏览器。点击 Mochi 才会发送课堂定义的结构化线索，由 Worker 调用 Kimi。

## 调整全站 AI 额度

在 Cloudflare 的 **Workers & Pages → blockcraft-kimi-classroom → Settings → Variables and Secrets**，编辑文本变量 **AI_BUDGET_CNY** 并点 **Deploy**。单位为人民币元，可保留两位小数。正式发布设置为 100，改成 0 可暂停新增付费调用。修改金额后沿用已有账本。后续常规代码部署保留控制台设置。

全站使用同一个 SQLite Durable Object。每次请求先在事务中预留最大费用，成功后按返回的 token 用量结算；结果未知保留预留额。余额不足以覆盖下一次预留时停止外发。访客自动取得独立签名会话，站点没有按人或按次数的配额。上限针对本站发出的模型调用，Cloudflare 托管及其他应用直接使用同一 API Key 的开销由各自账户管理。

模型为标准版 kimi-k3.1-pro，使用 5 分钟缓存。[Kimi 公开价格](https://www.kimi.com/news/kimi-k3-1-pro)。若供应商调整价格，应先暂停新增调用，更新 worker/provider.mjs 的费率和预留测试，再恢复额度。

## 构建和发布

使用 Node.js 22.18 或更高的兼容版本，在仓库根目录执行：

```sh
npm ci
npm run build
npm install --prefix worker
node --test worker/*.test.mjs
node worker/local.mjs --public
```

最后一条命令启动本地模拟课堂。正式 Worker 使用 wrangler.jsonc 的 production 环境，常规发布命令：

```sh
node worker/node_modules/wrangler/bin/wrangler.js deploy --env production --keep-vars
```

首次部署到一个新账户时，需先配置 MOONSHOT_API_KEY、随机 SESSION_SECRET（至少 32 字符），以及教师账本使用的随机 TEACHER_SECRET（至少 24 字符），均通过 Wrangler secret 或 Cloudflare 控制台设置。首次发布指定 `--var AI_BUDGET_CNY:100`，后续按控制台管理。预算缺失或格式无效时会暂停付费请求。已有的分组试点升级到正式环境时须保留 Worker 名称、Durable Object 命名空间和原密钥绑定。
