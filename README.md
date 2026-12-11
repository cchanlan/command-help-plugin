# 指令帮助插件

**QQ交流群：972915804**

查插件指令、按关键词搜功能、收藏常用命令，还能看本群和整个 Bot 的指令排行榜。

适用于 JiuLi 和云崽生态，**无需安装依赖、无需填写配置**。

## 安装

在机器人根目录执行：

```sh
git clone https://gitcode.com/ccxhan/command-help-plugin.git ./plugins/command-help-plugin
```

自动加载后发送 `#指令` 即可使用；没有自动加载时，重启机器人。需要 Node.js 18.17 或更新版本。

## 常用指令

| 想做什么 | 发送什么 |
| --- | --- |
| 看有哪些插件 | `#指令` |
| 看某个插件的指令 | `#指令 小火花` |
| 按关键词找指令 | `#指令 搜索 签到` |
| 查看文字版 | `#指令文字 小火花` |
| 检查一条指令能否匹配 | `#测试命令 #绑定` |
| 收藏一条指令 | `#指令收藏 #指令帮助` |
| 查看自己的收藏 | `#常用指令` |
| 删除收藏 | `#取消收藏 1` |
| 看本群累计排行 | `#指令统计` |
| 看本群本月排行 | `#指令统计本月` |
| 看整个 Bot 累计排行（仅主人） | `#Bot指令统计` |
| 看整个 Bot 本月排行（仅主人） | `#Bot指令统计本月` |

把“小火花”换成已安装的插件名即可。测试指令只检查匹配，不会执行被测命令。

统计固定显示前十，也支持今日、昨日、近7天，例如 `#群指令统计 今日`。本月从服务器当地每月 1 日算起；从插件启用后开始记录，重启不清零。

主人维护：`#指令更新` 更新插件，`#指令刷新` 刷新目录，`#指令状态` 查看状态。

更多用法发送 `#指令帮助`，或看[完整指令、翻页、QQBot 与进阶说明](docs/usage.md)。图片发送失败时自动改发文字。

## 效果预览

![本月群指令排行（示例数据）](docs/images/statistics.jpg)

[查看目录、帮助和指令卡片示例](docs/usage.md#效果预览)

## 源码与反馈

[GitCode](https://gitcode.com/ccxhan/command-help-plugin) · [Gitee](https://gitee.com/longhengmu/command-help-plugin) · [GitHub](https://github.com/cchanlan/command-help-plugin) · [问题反馈](https://github.com/cchanlan/command-help-plugin/issues) · [MIT](LICENSE)
