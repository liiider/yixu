# 衣序 · 灰色短夹克本机实测

本文记录首轮本机实验。本机视觉端口始终不向公网开放，手机正式站另有[在线找穿搭](AI.md#手机找穿搭)，需确认后才会传图。

**先[只看三张照片](http://127.0.0.1:4827/)。** 横滑或点击下一张。看看想不想照着穿，A、B、C 都可以，也可以全不选。想好后点照片看对照。页面不记录选择。

## 用自己的衣服试

- 点击「看衣橱对照」，先看独立测试衣橱。再点「用我的衣橱对照这张」，可以沿用夹克商品链接，也可以拍摄或选取自己相似的主件。点击「用这件找穿搭」后只核对原来那张图。若主件不符、照片下架或服务不可用，页面会说明。
- 也可以[直接找穿搭](http://127.0.0.1:4826/?looks)。从拍照、相册、商品链接或已有衣物开始。「今日」和可穿单品详情都有入口。全程使用同一个浏览器和端口，本机衣橱按浏览器来源隔离。
- 淘宝、天猫、京东等商品分享可以粘在「商品链接」里。无法公开读取时，直接选「上传商品截图」，电脑也可以粘贴图片。保留所选款色的完整衣服，先裁掉头像、订单、收货地址和无关商品。截图走单品照片流程，不从标题或商家宣传推断官方同款。
- 横滑或用左右箭头切换造型。锁形图标标出主件。点其余缩略图换旧衣，点空位可以拍照补充。选中同一套时保留局部更换，不再搜图。没有实物照片的条目会沿用衣橱的示意图。
- 贴链接或选新照片只做假设。确实拥有这件且可穿时再点「我有这件，加入衣橱」。商品截图默认不保存，可勾选「保留商品截图」。补缺时先识别，明确确认后再加入。测试数据不写入你的衣橱。
- 本机没有设置真实天气时，会忽略示例温度。已知的场合、步行、天气、待洗、停用和行李限制仍会影响匹配。

## 这次怎样核验

1. [十件清单](../tests/grey-jacket.inventory.json) 在搜索前锁定。主件为灰色短夹克，其余是白衬衫、黑色圆领短袖 T 恤、象牙白高领衫、靛蓝直筒牛仔裤、深咖直筒西裤、沙色宽松长裤、灰白德训鞋、黑色乐福鞋、银灰跑鞋。实验假定全部可穿。九件配角使用项目的[生成单品示意](image-prompts.md)，只作测试衣橱缩略图。未读取个人衣橱。
2. 输入是 Weekday 的[真实单品图](https://media.weekday.com/assets/003/a7/dc/a7dc536215f4d9314368dc81a24af3cef84c1d26_xxl-1.jpg?imwidth=768)，[商品链接](https://www.weekday.com/en-ww/p/women/jackets-and-coats/jackets/cropped-wool-blend-bomber-jacket-grey-melange-herringbone-1359862001/) 单独在空衣橱核验。输入图为品牌实物照，没有使用私人照片。单品识别得到灰、短、宽松、夹克，另观察到翻领和拉链。公开目录按品类、主色和版型找候选，不预设裤子和鞋。
3. 从 [Weekday](https://www.weekday.com/en-ww/women/jackets-and-coats/jackets/) 和 [COS](https://www.cos.com/en-ww/men/coats-and-jackets/grey) 的公开分类页读取商品记录，每次最多核对十个常规候选款，另可优先核对链接对应款。检查可打开的原图、人物构图、主件、层次、比例和鞋履。每款取首张符合全身构图的正面造型照，再做主件筛选、衣橱匹配和穿法去重。宽松、短款和颜色仍有视觉误差，站内最多展示三套。
4. 本轮入选的三张均为 Weekday 品牌照片。三张均为程序检索和本机视觉筛选结果。没有用公开示例模特图、生成穿搭图或手工选片填补名额。品牌分类页会换季，部分商品落地页可能受地区限制，核验时请同时看原图与款号。
5. 款色官方标识只说明主件。图片路径全部显示「相似穿法」。商品链接要与公开目录的款号、颜色、地址和图中主件相符才显示「这件的官方穿法」。不作整套同款、合身或本人试穿声明。

这台电脑两次从空缓存开始，首张约 29 秒，全轮用时 201–206 秒。紧接着用同款商品链接复查约 11 秒。图册更新、网络与机器性能会影响结果和耗时。

<details>
<summary>看完照片再展开 · 测试衣橱统计与逐件对照</summary>

固定十件中，展示 3 套，直接复现 0 套，替代复现 1 套，缺件 2 套。下面的结论只对应这十件，后续新增衣服不参与统计。

| 照片与出处 | 主件和比例 | 逐件对应及差异 | 结论 |
| --- | --- | --- | --- |
| [A · 1343300003](https://www.weekday.com/en-ww/women/jackets-and-coats/jackets/?page=2) · [原图](https://media.weekday.com/assets/003/ee/f7/eef74946d526b7766d12957fce7750a766503d1d_xxl-1.jpg?imwidth=768) · [款色页](https://www.weekday.com/en-ww/p/women/jackets-and-coats/jackets/wool-blend-funnel-jacket-dark-grey-melange-1343300003/) | 深灰宽短外套，领口高于测试夹克。合上夹克，保持上宽下窄。 | 灰色短夹克锁定。黑色九分裤用靛蓝直筒牛仔裤替代，卷到脚踝上方。黑色平底鞋用黑色乐福鞋替代。内搭不可见，不猜。 | 替代复现。裤脚宽度、颜色与鞋型有差别，卷起后需试穿核对。 |
| [B · 1346574001](https://www.weekday.com/en-ww/women/jackets-and-coats/jackets/?page=2) · [原图](https://media.weekday.com/assets/003/e1/db/e1dbe1ff6e47c1d1cccacb36437525f9ecaedc3b_xxl-1.jpg?imwidth=768) · [款色页](https://www.weekday.com/en-ww/p/women/jackets-and-coats/jackets/oversized-bomber-jacket-dark-grey-1346574001/) | 深灰短夹克收在腰间，裙摆与靴口接近。 | 灰色短夹克锁定。缺黑色中长半身裙、黑色高筒靴。长裤与低帮鞋无法保留这组比例。 | 缺 2 件 |
| [C · 1359862001](https://www.weekday.com/en-ww/women/jackets-and-coats/jackets/) · [原图](https://media.weekday.com/assets/003/ab/f4/abf4d67317507baed4dc4a4e62c296eb987a6c75_xxl-1.jpg?imwidth=768) · [款色页](https://www.weekday.com/en-ww/p/women/jackets-and-coats/jackets/cropped-wool-blend-bomber-jacket-grey-melange-herringbone-1359862001/) | 灰色短夹克敞开，短内搭与宽裤形成高低层次。 | 灰色短夹克锁定。缺黑色短款上衣、深绿阔腿裤、黑色运动鞋。黑 T 衣长、沙色宽裤颜色、浅色鞋均不满足这套要求。 | 缺 3 件 |

主件商品链接复核到 Weekday 1359862001，Grey Melange - Herringbone。链接入口能核实 C 的主件，空衣橱仍显示「如果有这件」。

**待真人验证。** 只有本人喜欢的那一张能用自己的衣服复现，试穿后还愿意这样出门，才通过。喜欢另一张、只有 A 能替代复现时，不能算验证通过。无需上传人像。

</details>

## 本机再次启动

在此机的 `D:\yixu` 下运行 `npm run looks`。命令检查并按需在后台启动本地视觉、应用和最近一次完整实验的照片页。只监听 127.0.0.1。照片页在 4827，真实应用在 4826，视觉模型在 18463。适合在本机浏览器按手机宽度试用。其他设备不能使用本机的 127.0.0.1 地址。

本次已准备好运行文件、模型和构建产物。改代码后执行 `npm run build` 生成 `dist/`。Node 24 的启动命令不加载个人 .env，关闭在线 AI、云端和同步。普通实例默认不开启视觉找图，仍可在本机搭配。自建者须明确配置 `YIXU_PERSONAL_LOOKS=1` 和 `YIXU_VISION_PORT`，使用受信任的本机视觉服务。公开站点和托管环境禁用此入口。

**新环境需要另备的文件** 均放在项目的 `.local/mvp-looks/`，不随代码分发。校验值为 SHA-256。

| 文件 | 来源 | 校验值 |
| --- | --- | --- |
| `llama-b13800-bin-win-cpu-x64.zip`，解压到 `llama-b13800/` | [llama.cpp b13800](https://github.com/ggml-org/llama.cpp/releases/tag/b13800) | `a019e2390e76e5dcc7a09d851feff3f2cd707192878ac02ccdea655294060822` |
| `Qwen3VL-4B-Instruct-Q4_K_M.gguf` | [Qwen 官方权重](https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF/tree/1cd86afb9a95c410a6038ab3b40d8b578c892266) | `66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a` |
| `mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf` | [对应的视觉投影文件](https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF/tree/1cd86afb9a95c410a6038ab3b40d8b578c892266) | `30ba2c7dd3127a4561b6cba9d13d0f711c91bdb38742e2f56d73c8cb596bd06d` |

## 使用范围与复查

- 本地视觉仅接收本人主动提交的单品图和来自允许来源的公开原图。浏览器将单品图重新编码为 JPEG。图册查询不带姓名、原始分享文字、衣橱清单或个人照片。诊断用的公开照片属性仅在进程内复用。检索新款需要互联网和本机算力。
- [Weekday 条款](https://www.weekday.com/en-ww/legal/terms-and-conditions/)、[COS 条款第 12.1 节](https://www.cos.com/content/dam/cos/Terms%20and%20Conditions/Terms%20and%20Conditions%20PDF%20Master.pdf#page=5)与 [ASKET 条款](https://www.asket.com/en-us/terms-conditions)列有个人非商业用途的范围。本次按本人在本机查看和比对理解，仅做临时视觉推理，不用于训练。未获得品牌专门的 AI、公开再发布或商业许可。仅在本机私用，不打包分发品牌照片。另见[原有素材规则](ASSETS.md)。
- 图片来源限制为公开目录及白名单域名。只处理能解码且大小受限的 JPEG。目录及原图在内存中可复用 30 分钟，之后须重新读取。相同公开图片字节的识别结果最多复用 8 小时。用户私照不进入此缓存。实验截图和入选原图另存于本机忽略目录，私人照片页只读本次实验的六个图片文件。
- 覆盖重点是上述灰短夹克和公开图册。鞋履等部分类目没有可用的独立目录入口，搜不到时不补图。站点拒绝读取、地区跳转或款色不能复核时，请用截图。没有绕过淘宝登录，也未验证其受限详情页的直读。相机通过手机浏览器文件选择器调用，在这台电脑上只实测了选图、截图、粘贴和裁剪。

### 开发测试

按[项目约定](../AGENTS.md)，测试时由子代理模拟视觉判断。界面可用模拟响应或已授权的实验记录回放。下面两条是首轮真实实验的记录，均会调用本机 Qwen，后续开发测试不运行。

- `npm run test:looks` 使用隔离 Edge 和 `piece-01.jpg` 复跑固定十件实验，记录 `run-*/result.json`、`verification.json` 及截图。输入图片校验值为 `c98693b1489040924ff80258378e61dc44717706fc1a206f23d65b93e8901acb`。清单校验值为 `04325272a45bf95b4e5ebc7fb915ed8af7b9048761b44e8f66221cbcdafe7bc0`。不同日期图册可能变化。
- `npm run test:looks-screenshot` 使用真实夹克照片和模拟的商品页文字测试截图流程，独立于固定清单。交互单测使用模拟响应，不能代替上述真实浏览器实测。
