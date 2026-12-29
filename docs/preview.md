# 枕星月眠 V2.1 体验与开发

| 梦屿 | 开瓶阅读 | 作息发现 |
| --- | --- | --- |
| ![日期下的梦瓶和岛上的三场收藏](dreams.png) | ![打开后显示插画、正文和标签](bottle.png) | ![习惯先显示一行摘要](insights.png) |

上图来自浏览器预览，使用虚构数据。微信小程序打开时不会写入这些示例。

## 从哪里开始

- **微信开发者工具** 中导入仓库根目录，使用有权限的 AppID。可以直接体验打卡、梦境、作息统计和文件备份。
- **浏览器** 中可运行同一套页面。安装 Node.js 24，在仓库根目录运行 `node web/build.mjs`，直接打开生成的 `枕星月眠 V2.html`。改动源文件后重新构建。
- **可选联网功能** 需要独立服务。构建后运行 `node server/server.mjs`，打开 [本机预览](http://127.0.0.1:41729/)。原生端的 `utils/service.js` 默认留空服务地址。配置方法、共享内容与保留期限见[服务说明](../server/README.md)。

## 建议试用流程

1. 在浏览器用示例模式进入「梦屿」。打开同一月份的不同瓶子，观察正文和标签出现的时机。选一场未收藏的梦挂到岛上，试试取消和替换。取下后可再次从原日期打开。
2. 在「星图 → 作息发现」展开某项习惯，核对两组夜晚数与平均时间。未填写的夜晚不算作未选该习惯。每组至少有三晚才比较，结果只描述记录中的差异。
3. 在「我的 → 备份与迁移」导出后再导入，先核对冲突预览。合并优先保留本机记录和收藏。替换前请备份。

## 兼容与隐私

原生端沿用 `sleep_records`、`notes` 和 `user_settings`。旧版未标注类型的睡眠仍按主睡眠处理，只有明确选择的小憩才单列。历史周报按记录和作息标准重新计算，沿用对应周的阅读状态。旧梦境没有收藏字段时不会自动挂岛。

示例模式刷新即重置。要长期保存请切换到「本地记录」。浏览器按来源隔离存储，与微信小程序相互独立。即使使用示例模式，主动连接服务后创建的配对与云端备份也会真实写入服务。

JSON 文件包含梦境和未拆开的信。需要保密时请选择 MOON 加密备份，并单独保管密码。导出文件和 `server/.data` 请勿提交到仓库。

## 回归测试

在仓库根目录用 Node.js 24 执行。以下命令适用于 PowerShell。

```powershell
node --test (Get-ChildItem -LiteralPath tests -Filter '*.cjs' | ForEach-Object FullName)
node web/build.mjs
Get-ChildItem -LiteralPath tests -Filter 'browser-*.mjs' | ForEach-Object { node $_.FullName }
```

- 原生离线编译检查从环境变量 `WX_COMPILERS` 指定的目录调用 `wcc` 和 `wcsc`，可用 `miniprogram-compiler@0.2.3` 对应平台的二进制文件。未设置时跳过此项。
- 浏览器测试需本机可加载 `playwright-core`，可用 `NODE_PATH` 指向其所在的 `node_modules`。Chrome 路径可通过 `CHROME_PATH` 指定。服务测试使用临时数据库和模拟模型。
- 发布前仍需在微信真机核对文件收发、保存相册、音频和后台行为。跨设备 HTTPS 访问与真实模型服务需单独验证。

## 资源与许可

原生端与预览版共用资源。重制时在仓库根目录运行 `node tools/assets.mjs`、`node tools/scenes.mjs`、`node tools/bottles.mjs`，需要 `@napi-rs/canvas@1.2.1` 和 `@breezystack/lamejs@1.2.7`。四段环境音由程序生成。

备份功能优先使用 Web Crypto。原生兼容代码包含 [@noble/ciphers 1.3.0](../utils/noble-ciphers-LICENSE.txt) 和 [@noble/hashes 1.8.0](../utils/noble-hashes-LICENSE.txt)。安装这两个版本和 esbuild 0.25.12 后可以重新打包。

```sh
esbuild tools/noble-entry.js --bundle --minify --format=cjs --platform=browser --target=es2017 --outfile=utils/noble.js
```
