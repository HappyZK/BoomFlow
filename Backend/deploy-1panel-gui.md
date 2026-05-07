# BoomFlow OTA 后端 1Panel GUI 部署文档

这份文档只讲一件事: 把 `Backend/` 里的 OTA 后端部署到 1Panel 服务器上，并尽量通过 GUI 完成。

不包含这些内容:

- 桌面端打包和签名
- CI 自动发布
- 本地 `localhost` 联调

如果你只想把 OTA 服务先跑起来，并能通过网页管理发版，这份文档直接照着做就够了。

## 推荐架构

推荐用下面这条线，和 1Panel 的使用习惯最贴近:

- 1Panel `文件` 管理代码和配置文件
- 1Panel `容器 -> 编排` 启动 OTA 服务
- 1Panel `网站` 创建反向代理站点
- 1Panel `证书` 申请或上传 HTTPS 证书
- 日常发版直接访问 OTA 后端自带的 `/admin` 页面

对应关系如下:

- 容器内服务监听 `8080`
- 主机本地映射 `127.0.0.1:9090`
- 1Panel 反向代理把 `https://你的域名/*` 转发到 `http://127.0.0.1:9090`

## 部署前准备

开始前请确认:

- 已安装 1Panel，且容器功能可用
- 域名已经解析到这台服务器，例如 `ota.flow.example.com`
- 服务器的 `80` 和 `443` 端口已放行
- 你手里有当前仓库里的 `Backend/` 目录内容

建议使用的目录:

- 项目目录: `/opt/boomflow-ota/backend`
- 数据目录: `/opt/boomflow-ota/data/ota`

## 第 1 步: 上传后端目录到服务器

尽量走 1Panel GUI:

1. 打开 1Panel `文件`
2. 新建目录 `/opt/boomflow-ota`
3. 把本仓库里的整个 `Backend/` 目录上传到 `/opt/boomflow-ota/backend`

说明:

- 用整个 `Backend/` 目录，是因为当前部署方式会直接用 [Dockerfile](./Dockerfile) 在服务器上构建镜像
- 如果文件很多，先把 `Backend/` 打成一个压缩包，再上传后在 1Panel 里解压会更省事
- 1Panel 官方文件管理支持上传、下载、解压等操作

## 第 2 步: 配置 `.env`

进入 `/opt/boomflow-ota/backend` 目录后，新建一个 `.env` 文件，内容可直接参考仓库里的 [.env.example](./.env.example)。

最小可用示例:

```dotenv
OTA_PUBLIC_BASE_URL=https://ota.flow.example.com
OTA_DOWNLOAD_BASE_URL=https://ota.flow.example.com
OTA_ADMIN_TOKEN=替换成一段足够长的随机字符串
OTA_BIND_IP=127.0.0.1
OTA_HOST_PORT=9090
OTA_DATA_HOST_DIR=/opt/boomflow-ota/data/ota
OTA_CHUNK_SIZE=4194304
OTA_MAX_UPLOAD_SIZE=2147483648
```

字段建议:

- `OTA_PUBLIC_BASE_URL`: 外部用户真正访问的 HTTPS 地址
- `OTA_DOWNLOAD_BASE_URL`: 大多数情况下和 `OTA_PUBLIC_BASE_URL` 保持一致
- `OTA_ADMIN_TOKEN`: 后台管理页 `/admin` 和管理 API 的鉴权令牌，不要用弱口令
- `OTA_BIND_IP`: 建议固定为 `127.0.0.1`，不要直接暴露到公网
- `OTA_HOST_PORT`: 主机本地端口，文档下面默认用 `9090`
- `OTA_DATA_HOST_DIR`: 数据持久化目录，升级容器时不要删

## 第 3 步: 用 1Panel 编排启动容器

仓库里已经准备好了 [docker-compose.yml](./docker-compose.yml)，直接用 1Panel 的编排功能即可。

操作路径:

1. 打开 1Panel `容器 -> 编排`
2. 点击 `创建编排`
3. 选择 `路径选择`
4. 选中 `/opt/boomflow-ota/backend/docker-compose.yml`
5. 创建并启动

为什么推荐 `路径选择`:

- 1Panel 官方文档说明，编排支持 `编辑`、`路径选择`、`编排模版` 三种方式
- 这里已经有现成的 Compose 文件，直接选路径最省事
- 后续你更新了该目录下的配置，再回到编排里重建或重启即可

启动成功后，建议马上看两处:

- `编排详情` 是否已经显示容器处于运行中
- `容器日志` 里是否出现类似下面的信息

```text
BoomFlow OTA server listening on :8080
OTA public base URL: https://ota.flow.example.com
```

如果容器没起来，优先检查:

- `.env` 是否存在
- `OTA_ADMIN_TOKEN` 是否为空
- `OTA_DATA_HOST_DIR` 对应目录是否可写
- 服务器能否正常拉取 `golang:1.25-alpine` 和 `alpine:latest`

## 第 4 步: 在 1Panel 创建反向代理站点

容器启动后，不建议直接把 `9090` 暴露给公网，还是交给 1Panel 的网站层来接域名和 HTTPS。

操作路径:

1. 打开 1Panel `网站`
2. 选择 `创建网站`
3. 类型选择 `反向代理`
4. 主域名填写你的 OTA 域名，例如 `ota.flow.example.com`
5. 代理地址填写 `http://127.0.0.1:9090`
6. 保存

如果这个域名的站点已经存在，也可以进入站点详情，在 `基本设置` 或 `反向代理` 相关配置里把代理地址指向 `http://127.0.0.1:9090`。

## 第 5 步: 配置 HTTPS

OTA 场景建议直接使用 HTTPS，不要让桌面客户端走明文下载。

推荐 GUI 流程:

1. 打开 1Panel `网站 -> 证书`
2. 如果还没有 ACME 账户，先创建一个
3. 为 `ota.flow.example.com` 申请证书，或者上传现有证书
4. 回到该 OTA 站点的 HTTPS 设置
5. 选择刚刚申请或上传的证书
6. `HTTP 选项` 选择自动跳转到 HTTPS

可选增强:

- 打开 HSTS
- 保持仅通过域名访问，不直接开放容器端口

## 第 6 步: 验证服务是否已经通了

部署完成后，先验证两个地址:

1. `https://ota.flow.example.com/healthz`
2. `https://ota.flow.example.com/admin`

预期结果:

- `/healthz` 返回 `{"ok":true}`
- `/admin` 能打开内置的网页管理后台

说明:

- 如果 `/healthz` 正常，但 `/ota/...` 还是 `404`，这通常只是因为你还没发布任何版本
- `/admin` 页面能打开，不代表 token 正确，真正提交上传或发布时才会校验 `OTA_ADMIN_TOKEN`

## 第 7 步: 后续尽量走网页发版

既然目标是尽量 GUI，那发版也建议优先用内置管理页，而不是命令行脚本。

打开:

```text
https://ota.flow.example.com/admin
```

第一次使用:

1. 在页面上输入 `OTA_ADMIN_TOKEN`
2. 点击 `Save`
3. 按需填写 `channel / platform / arch / version`
4. 直接拖拽文件上传
5. 点击 `Upload & Publish`

常见两种上传方式:

### 1. Tauri 桌面整包 OTA

建议填写:

- `channel`: `stable`
- `platform`: `windows`
- `arch`: `x86_64`

上传文件:

- `BoomFlow Desktop_<version>_x64-setup.exe`
- `BoomFlow Desktop_<version>_x64-setup.exe.sig`

发布后可验证:

```text
https://ota.flow.example.com/ota/stable/windows/x86_64/0.1.0
```

如果线上版本比 `0.1.0` 新，会返回 updater JSON；如果已经是最新版，会返回 `204 No Content`。

### 2. 资源 OTA

建议填写:

- `channel`: `stable`
- `platform`: `resources-win32`
- `arch`: `x64`

上传文件:

- `latest.yml`
- `latest.yml` 里引用到的全部产物文件

发布后可验证:

```text
https://ota.flow.example.com/ota/stable/resources-win32/x64/latest.yml
```

## 第 8 步: 升级和备份建议

升级 OTA 后端时，重点是保住数据目录，不是保住容器本身。

建议保留:

- `.env`
- `OTA_DATA_HOST_DIR` 对应目录

典型升级方式:

1. 在 1Panel `文件` 里替换 `/opt/boomflow-ota/backend` 下的代码
2. 回到 `容器 -> 编排`
3. 重建或重新启动编排
4. 确认数据目录仍然挂载到原位置

不要做的事:

- 不要删除 `OTA_DATA_HOST_DIR`
- 不要把 `OTA_BIND_IP` 改成 `0.0.0.0` 再裸露到公网
- 不要把 `OTA_ADMIN_TOKEN` 写死成公开示例值

## 常见问题

### `502 Bad Gateway`

优先检查:

- 容器是否真的启动成功
- 1Panel 反向代理是否指向了 `http://127.0.0.1:9090`
- 日志里是否有 `OTA_ADMIN_TOKEN is required`

### `/admin` 能打开，但上传时报 `401`

通常是 `OTA_ADMIN_TOKEN` 不一致:

- 页面里保存的 token 不对
- `.env` 里的 `OTA_ADMIN_TOKEN` 已改，但容器还没重建

### `/healthz` 正常，但 OTA 下载地址返回 `404`

优先检查:

- 是否已经发布过对应 `channel / platform / arch`
- 访问路径是否和发布时填写的一致
- Tauri OTA 是否用了 `windows / x86_64`
- 资源 OTA 是否用了 `resources-win32 / x64`

### HTTPS 正常，但客户端下载失败

优先检查:

- `OTA_PUBLIC_BASE_URL` 是否就是最终公网 HTTPS 域名
- `OTA_DOWNLOAD_BASE_URL` 是否填错成了内网地址
- 证书是否绑定到了正确域名

## 这份文档对应的仓库文件

- Compose: [docker-compose.yml](./docker-compose.yml)
- 环境变量示例: [.env.example](./.env.example)
- 服务入口: [cmd/ota-server/main.go](./cmd/ota-server/main.go)
- 路由定义: [internal/httpapi/router.go](./internal/httpapi/router.go)
- 管理后台页面: [internal/httpapi/admin.html](./internal/httpapi/admin.html)

## 参考资料

- 1Panel 编排: <https://1panel.cn/docs/v2/user_manual/containers/compose/>
- 1Panel 创建网站: <https://1panel.cn/docs/v2/user_manual/websites/website_create/>
- 1Panel 网站基本设置 / HTTPS: <https://1panel.cn/docs/v2/user_manual/websites/website_config_basic/>
- 1Panel 申请证书: <https://1panel.cn/docs/v2/user_manual/websites/certificate_create/>
- 1Panel 上传证书: <https://1panel.cn/docs/v2/user_manual/websites/certificate_upload/>
- 1Panel 文件管理: <https://1panel.cn/docs/v2/user_manual/hosts/file/>
