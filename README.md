# dsh-douyin-dm-reader

一个给 DSH 用的抖音私信只读插件。

它优先复用本机 dsh-douyin-scroll 已保存的抖音登录态，通过只读 HTTP 通道读取会话和消息；HTTP 通道失败时再使用本机浏览器 profile，提供两个 DSH 工具：

- douyin_dm_list：列出当前账号可见的私信会话、数字 peer_uid 和最近一条预览。
- douyin_dm_read：按 peer_uid、sec_uid 或昵称读取最近消息。

插件没有发私信、回消息、点赞或关注能力。登录态优先复用本机 dsh-douyin-scroll 的 douyin-duty 目录（Cookie 只由本机 Python 进程读取，不会写入仓库或上传远程服务）。打开会话时抖音可能把消息标记为已读。

## 安装

    git clone https://github.com/fengyouyinli0721/read_rewire.git
    cd read_rewire
    node selfcheck.mjs
桌面版请在 DSH 应用的插件管理里添加这个本地目录。允许命令行管理的 profile 可以使用：

    dsh plugin --profile web add link:<本目录绝对路径>

安装后重启 DSH，让 bundle patch 生效。

## 第一次登录

    node tools/login.mjs

在弹出的浏览器窗口里登录抖音，登录完成后关闭该窗口。之后 DSH 工具会使用同一个本机 profile 启动无头浏览器读取私信。

如果浏览器安装在特殊位置，可以先设置 DOUYIN_BROWSER 为浏览器完整路径。

如果本机已安装 dsh-douyin-scroll，插件会自动复用 DSH_HOME/douyin-duty/chrome-profile 和对应运行状态；否则使用 DSH_HOME/douyin-dm-reader/。也可以通过 DOUYIN_DM_HOME 指定数据目录。

## 在 DSH 里使用

先调用 douyin_dm_list 找到会话昵称和 sec_uid，再调用 douyin_dm_read，例如：

    {
      "peer_id": "对方的 sec_uid",
      "limit": 30
    }

昵称必须精确匹配；同名会话不会自动猜测，避免读错人。

## 限制

- 需要抖音网页版在当前账号下能看到这些会话。
- 消息发送方通过头像左右位置判断；无法可靠判断的消息会标记为 unknown。
- 抖音页面结构变化可能导致读取失败，错误会原样返回。
- 抖音可能在打开会话时把消息标记为已读。
- 插件只读取当前登录账号有权限看到的内容，请遵守抖音规则和当地法律。

## 本地验证

    node selfcheck.mjs
    node --check index.js
    node --check lib/hostdeps.mjs
    node --check lib/paths.mjs
    node --check lib/chrome.mjs
    node --check tools/login.mjs
    node --check tools/dm-read.mjs





