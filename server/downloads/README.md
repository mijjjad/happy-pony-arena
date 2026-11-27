# 安装包存放目录

网站上的下载按钮不是写死的链接：`GET /api/client/release` 会扫描这个目录，
只有真实存在的安装包才会被发布出去。

## 放什么

    Happy-Pony-Arena-Setup-<major>.<minor>.<patch>.exe

文件名必须严格符合这个格式（版本号三段数字）。可以同时放多个版本，
版本号最大的是"当前版本"，其余的自动列在"更早的版本"里。

可选：同名的 `.sha256` 文件（`sha256sum` 的输出格式即可）。
有它就用它，没有就现场计算——打包机上顺手生成一份，网站首页的校验值
就不会依赖服务器现算。

## 不要放什么

* 源码包、调试符号、`.map` 文件。
* 任何带账号密钥、签名证书、私钥的东西。

## 为什么不在仓库里

`.gitignore` 里有 `server/downloads/*.exe`。安装包是几十 MB 的二进制，
应该挂在发布页或对象存储上，由部署脚本拷进这个目录；仓库只保留这份说明。

## 部署时

    scp dist/Happy-Pony-Arena-Setup-0.2.2.exe  server/downloads/
    ssh <host> 'cd /srv/happy-pony-arena && ls server/downloads/'

不需要重启服务：清单每次请求都会重新读目录。
