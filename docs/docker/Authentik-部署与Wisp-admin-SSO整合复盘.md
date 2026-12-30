---
title: Authentik 部署与 Wisp-admin 单点登录整合复盘
date: 2026-12-30
tags:
  - Docker
  - Authentik
  - OIDC
  - SSO
  - Nginx
  - Spring Boot
  - Vue
  - 运维
---

# Authentik 部署与 Wisp-admin 单点登录整合复盘

先在 CentOS 7 服务器上部署 Authentik，再把 Wisp-admin 接入 OIDC 单点登录，最后在生产环境完成部署和验收。

把遇到的问题和可复用配置放在一起。

## 最后跑通的结构

这次形成了两条相关但不同的登录链路：

~~~text
身份中心与后台入口
浏览器 → sso.andart.com.sg → 主机 Nginx（443）
                              → Authentik（127.0.0.1:19000）

浏览器 → admin-center.andart.com.sg → Nginx → Vue 静态工作台
                                           → 打开已配置的管理项目

Wisp-admin 自己的登录
浏览器 → wisp-admin.dermottech.com（Vue）
       → Authentik：OIDC 授权码 + PKCE
       → /auth/callback
       → Wisp 服务端验证 ID Token、查询身份绑定
       → 签发 Wisp-admin 本地管理员 Ticket
~~~

Authentik 负责确认用户身份。Wisp 服务端负责把 Authentik 身份映射到已有管理员、沿用本地角色并签发自己的管理会话。只把用户送到 Authentik，不能代替 Wisp-admin 服务端的身份绑定和会话处理。

门户与 Wisp-admin 分别使用自己的 OIDC Provider、Client ID 和回调地址，不能混用。

## 先认几个词

| 名称 | 这次配置里的意思 |
| --- | --- |
| Authentik | 自建身份中心，负责用户登录并向应用签发身份凭证。 |
| IdP | Identity Provider，身份提供方。本次是 Authentik。 |
| OIDC | OpenID Connect，在 OAuth 2.0 上增加用户身份认证约定。 |
| Provider | Authentik 中为一个应用提供 OIDC 或 SAML 能力的配置。 |
| Issuer | 身份凭证的签发者地址。服务端要按完整 URL 校验，路径和末尾斜杠都要一致。 |
| Client ID | 应用的公开标识，不是 Client Secret。浏览器端可以读取它。 |
| Redirect URI | 登录成功后允许跳回应用的精确地址。协议、域名、端口和路径都要匹配。 |
| ID Token | Authentik 签发的身份凭证，通常是 JWT；它不是 Wisp-admin 的管理会话。 |
| sub | ID Token 中稳定标识某个身份的字段。本次按 Issuer 和 sub 绑定本地管理员。 |
| PKCE | Proof Key for Code Exchange，授权码流程中的额外校验。浏览器应用不能安全保存 Client Secret，所以使用公开客户端和 PKCE。 |
| 本地 Ticket | Wisp 服务端签发的管理会话，有自己的权限和有效期；当前有效期为 8 小时。 |

## 部署 Authentik

### 服务器和 Compose

Authentik 部署目录是服务器上的 `/root/authentik`。服务器原来已经运行家具站点的 Compose 项目；本次所有 Compose 操作都在 Authentik 目录执行。

~~~bash
mkdir -p /root/authentik
cd /root/authentik
wget -O compose.yml https://goauthentik.io/version/2026.11/lifecycle/container/compose.yml
docker compose config
docker compose up -d
docker compose ps
~~~

部署版本为 Authentik 2026.11.1。Compose 服务包括 PostgreSQL、Authentik server 和 worker。server 接收网页登录和认证请求；worker 处理后台任务；二者等 PostgreSQL healthcheck 通过后启动。

.env 只放服务器上的数据库密码和 Authentik Secret Key，不提交 Git，也不发到聊天或工单中。可复用的变量结构如下，尖括号里的值要在服务器上单独生成：

~~~dotenv
PG_DB=authentik
PG_USER=authentik
PG_PASS=<独立的数据库强密码>
AUTHENTIK_SECRET_KEY=<Authentik Secret Key>
AUTHENTIK_TAG=2026.11.1
COMPOSE_PORT_HTTP=19000
COMPOSE_PORT_HTTPS=9443
~~~

PG_PASS 和 AUTHENTIK_SECRET_KEY 使用不同的随机值。`.env` 不提交 Git，也不要贴到聊天或工单里。

### PostgreSQL 首次初始化失败

数据库第一次启动时 unhealthy 并反复重启。日志中有：

~~~text
could not write to file "postmaster.pid": Operation not permitted
FATAL: could not write to file "pg_wal/xlogtemp.32": Operation not permitted
initdb: removing contents of data directory
~~~

当时检查得到这些信息：

- 镜像是 postgres:16-alpine。
- Docker named volume 挂载为可写，目录属主 UID/GID 70，权限 700。
- 容器里以 postgres 用户 UID 70 创建和删除测试文件成功。
- 宿主文件系统是 ext4，SELinux 是 Disabled。
- 没有发现 Postgres 服务配置了 read_only、cap_drop 或 user 限制。
- 主机是 CentOS Linux 7，内核 3.10.0-1160.119.1.el7.x86_64，Docker Server 26.1.4，Compose 2.27.1。

这些信息说明卷可以写入，SELinux 也处于 Disabled；但它们没有解释 PostgreSQL 为什么仍然报权限错误。之后日志显示初始化完成，服务开始接受连接并转为 healthy。你不记得当时采用方案 1 的具体改动，因此这里把根因和修复配置都标为未确认，不提供猜测性的“解决命令”。

下次排查先收集状态和卷信息，不要一看到错误就删卷：

~~~bash
docker compose ps
docker compose logs --tail=200 postgresql
docker inspect --format '{{range .Mounts}}{{println "RW=" .RW "source=" .Source "destination=" .Destination}}{{end}}' authentik-postgresql-1
docker inspect --format 'Image={{.Config.Image}} User={{.Config.User}} ReadonlyRootfs={{.HostConfig.ReadonlyRootfs}}' authentik-postgresql-1
findmnt -T /var/lib/docker/volumes/authentik_database/_data -o TARGET,FSTYPE,OPTIONS
stat -c 'owner=%u:%g mode=%a path=%n' /var/lib/docker/volumes/authentik_database/_data
~~~

容器名和卷名按 docker compose ps 输出调整。卷里可能已经有数据，未经备份不要删除。

### 9000 端口冲突

Authentik HTTP 容器端口是 9000，但主机的 127.0.0.1:9000 已经被 PHP-FPM 占用。ss -lntp 查到冲突后，把宿主端口换成 19000，容器内部仍使用 9000：

~~~yaml
services:
  server:
    ports:
      - "127.0.0.1:${COMPOSE_PORT_HTTP:-19000}:9000"
      - "127.0.0.1:${COMPOSE_PORT_HTTPS:-9443}:9443"
~~~

最终容器映射为 127.0.0.1:19000->9000 和 127.0.0.1:9443->9443。宿主端口绑定回环地址，公网不能直接访问；主机 Nginx 从本机转发过去。

~~~bash
ss -lntp | grep -E ':(9000|9443|19000)([[:space:]]|$)' || true
~~~

### Nginx 反代和 HTTPS

Authentik 使用 sso.andart.com.sg。服务器 Nginx 对外监听 80/443，把 HTTPS 请求转发到本机 127.0.0.1:19000。证书路径要换成服务器上真实、且覆盖该域名的证书和私钥：

~~~nginx
server {
    listen 80;
    server_name sso.andart.com.sg;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name sso.andart.com.sg;

    ssl_certificate     <证书链文件实际路径>;
    ssl_certificate_key <私钥文件实际路径>;
    ssl_protocols TLSv1.2;

    location / {
        proxy_pass http://127.0.0.1:19000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
    }
}
~~~

如果使用 $connection_upgrade，在 Nginx 的 http 配置上下文中加入 WebSocket 映射，不能放到 server 里面：

~~~nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}
~~~

Authentik 反代需要保留 Host、原始协议、客户端地址，并支持 WebSocket Upgrade。上面是可复用的配置骨架；上线前核对当前 Nginx 版本和证书路径。修改后先检查配置，再重载服务：

~~~bash
sudo nginx -t
sudo systemctl reload nginx
~~~

设置 sso.andart.com.sg 时遇到过 Authentik A00004。后来发现 Nginx 的修改没有保存；保存并重载后域名可以访问。curl 得到 302 是 Authentik 把请求送往登录流程的表现，本身不代表部署失败。

检查 Wisp Provider 的 discovery 文档：

~~~bash
curl -fsS \
  https://sso.andart.com.sg/application/o/wisp-chat-admin/.well-known/openid-configuration
~~~

输出中的 issuer 必须和 Wisp 服务端配置完全一致。

### 证书和子域名

你检查过 sweetme.sg 证书。证书界面显示 CN 为 sweetme.sg、颁发者为 ZeroSSL ECC DV SSL CA 2，但截图中没有展示主题备用名称（SAN）。因此不能从那张图确认它覆盖哪些域名，也不能据此认定是通配证书。

判断证书能不能用于某个站点，应看 SAN 是否包含完整主机名，或匹配该主机名的通配 DNS 名。更换成另一个子域名可以，但要配置覆盖它的证书。最终 sso.andart.com.sg 已能访问；最终证书的 SAN 文本没有保存在现存附件里。

## 搭建后台工作台入口

最初想法是做一个 Vue 静态门户，集中列出不同后台项目。Nginx 托管页面，Authentik 负责统一登录，不另建门户登录服务。项目路径是 `/Users/mtx/Documents/dqzx/admin-center`。门户展示已登记的后台入口；每个后台再单独接入 OIDC。

![后台工作台的组织账号登录入口](/images/docker/authentik/01-workspace-login-portal.png)


~~~dotenv
VITE_AUTHENTIK_AUTHORITY=https://sso.andart.com.sg/application/o/admin-center/
VITE_AUTHENTIK_CLIENT_ID=txbLho0jVJNILQpF0fr2NziX65kfcgA3ITBEnmf5
~~~

登记的回调包括 `https://admin-center.andart.com.sg/auth/callback` 和本地开发地址 `http://localhost:5173/auth/callback`。这组配置只属于工作台门户。

注销回调登记为 `https://admin-center.andart.com.sg/auth/logout/callback`。门户 Provider 与 Wisp-admin Provider 是两套配置，各自有自己的客户端 ID 和回调。

![admin-center Provider 的公开 Client ID、回调 URI 和客户端类型](/images/docker/authentik/02-admin-center-provider-client.png)

![admin-center Provider 的注销 URI](/images/docker/authentik/03-admin-center-logout-uri.png)

![工作台项目的 OIDC 环境变量示例](/images/docker/authentik/04-admin-center-env.png)

工作台页面没有显示 Authentik 密码框时，浏览器可能已经保存了 Authentik 登录会话。OIDC 请求复用这个会话后会直接返回应用，所以这不代表工作台跳过了身份验证。

## Wisp-admin 接入 OIDC

### Authentik Provider

Wisp-admin 前端路径是 /Users/mtx/Documents/dqzx/tianmiwo/nova-im/admin，服务端路径是 /Users/mtx/Documents/dqzx/tianmiwo/nova-im-backend/tianmiwo-im-serivce。

Authentik 里为 Wisp-admin 单独创建了 Application 和 OAuth2/OpenID Connect Provider，slug 是 `wisp-chat-admin`。生产 Issuer 和公开 Client ID 为：

~~~text
Issuer:    https://sso.andart.com.sg/application/o/wisp-chat-admin/
Client ID: KznwOfDFUx30RYPtRj6U0hSQCUmnB0hSkYbnv7JX
~~~

Provider 配置记录：

| 字段 | Wisp-admin 设置 |
| --- | --- |
| 类型 | OAuth2/OpenID Connect |
| Client Type | Public |
| Authorization Flow | 配置记录为 `default-provider-authorization-implicit-consent`；若要完全复刻，发布前在 Provider 编辑页复核 |
| Invalidation Flow | default-provider-invalidation-flow |
| 生产回调 | https://wisp-admin.dermottech.com/auth/callback |
| 本地回调 | `http://localhost:5173/auth/callback` |
| Scope | openid profile email |

Authentik 中的 Authorization Flow 决定身份中心怎样处理登录和授权步骤；浏览器端仍使用 Authorization Code + PKCE。这个 Flow 名字里的 “implicit-consent” 不等于浏览器使用 OAuth Implicit Grant；两者是不同配置。

回调必须精确匹配。界面中的 strict: 是匹配模式，不是 URI 字符串的一部分。生产和开发地址分别登记，不用宽泛通配符替代具体回调。

![Authentik 新建后台应用的向导](/images/docker/authentik/05-create-authentik-application.png)

![创建 Provider 前的 Provider 列表](/images/docker/authentik/06-provider-list.png)

![选择 OAuth2/OpenID Connect Provider 类型](/images/docker/authentik/07-select-oidc-provider.png)

![Wisp-admin Provider 的公开客户端和授权配置](/images/docker/authentik/08-provider-public-client.png)

![Provider 的高级认证和失效流程配置](/images/docker/authentik/09-provider-advanced-flow.png)

![Application 向导中的策略、用户和组绑定步骤](/images/docker/authentik/10-application-binding.png)

![Authentik Application 的绑定列表状态](/images/docker/authentik/11-binding-list.png)

![Authentik 中 Wisp-admin Provider 的 Issuer 信息](/images/docker/authentik/12-wisp-provider-summary.png)

![Wisp-admin Provider 页面显示 Client ID 与回调 URI](/images/docker/authentik/13-wisp-provider-client-id-and-redirect.png)

![Provider 的生产和本地 Redirect URI 配置](/images/docker/authentik/14-wisp-provider-redirect-uris.png)

![配置回调地址后再次核对的截图](/images/docker/authentik/15-wisp-provider-redirect-uris-confirmation.png)

### Spring 服务端

生产 OIDC 配置写在 `application-prod.yml`，由 `prod` profile 读取：

~~~yaml
admin:
  oidc:
    issuer: https://sso.andart.com.sg/application/o/wisp-chat-admin/
    client-id: KznwOfDFUx30RYPtRj6U0hSQCUmnB0hSkYbnv7JX
~~~

服务端在 `/admin/auth/oidc` 下提供三个接口：

| 接口 | 作用 |
| --- | --- |
| POST /admin/auth/oidc/login | 接收 Authentik ID Token，验证身份绑定后签发本地 Wisp Ticket。 |
| POST /admin/auth/oidc/bind | 需要现有 Wisp 管理员 Ticket，把当前 Authentik 身份绑定到当前管理员。 |
| POST /admin/auth/oidc/status | 查询当前管理员的绑定状态，需要现有 Wisp Ticket。 |

服务端根据 Issuer discovery 获取 OIDC metadata 和 JWKS，验证签名、`iss`、`aud` 和时间字段；允许 60 秒时钟偏差。多个 audience 时要求 `azp` 与当前 Client ID 一致。Token 还必须带 `sub`、`iat` 和 `exp`。服务端保存 ID Token 的哈希，拦截重复提交，并在 Token 过期后再保留 5 分钟防重放记录。

绑定按 (issuer, subject) 对应本地管理员账号。第一次绑定必须先用现有管理员密码登录；不会自动创建管理员，也不会按邮箱猜测绑定对象。管理员权限继续使用 Wisp 本地角色。

`db/V18__admin_oidc.sql` 新增两张表：

- im_admin_oidc_identity 保存 Authentik 身份到本地用户名的唯一映射。
- im_admin_oidc_token 保存已使用 Token 的哈希和过期时间，用于防重放。

上线时你确认生产库中已有这两张表，所以没有再手动创建。迁移 SQL 保留在仓库里，供其他环境和部署追踪使用。

代码集中在服务端 `im-admin` 模块：`AdminOidcConfiguration.java` 和 `AdminOidcConfiguredCondition.java` 配置 JWT 校验；`AdminOidcIdentity.java` 验证 ID Token 并协调登录、绑定和状态查询；`AdminOidcController.java` 暴露接口；`AdminIdentity.java` 负责身份绑定、防重放和本地 Ticket；`mapper/AdminMapper.java` 读写身份映射；`AdminModels.java` 定义请求和响应。依赖在 `im-admin/pom.xml`，配置在 `im-admin/src/main/resources/application-prod.yml`，建表语句在 `db/V18__admin_oidc.sql`。

### Vue 管理端

Vue 使用 oidc-client-ts 3.5.0，以 Authorization Code + PKCE 开始登录，回调地址是 /auth/callback。回调页从浏览器的 OIDC 状态中取得 ID Token，把它交给 Wisp 服务端验证；浏览器不自行决定管理员角色。

实现分在三个前端文件：`admin/src/auth/oidc.ts` 负责 OIDC 客户端、回调地址和登录偏好；`admin/src/views/LoginPage.vue` 负责本地登录和 Authentik 登录入口；`admin/src/views/OidcCallbackPage.vue` 处理登录或绑定回调。`admin/src/stores/auth.ts` 负责把服务端返回的 Wisp Ticket 保存为管理端会话，并在退出时清理本地自动登录偏好。

前端构建变量：

~~~dotenv
VITE_AUTHENTIK_AUTHORITY=https://sso.andart.com.sg/application/o/wisp-chat-admin/
VITE_AUTHENTIK_CLIENT_ID=KznwOfDFUx30RYPtRj6U0hSQCUmnB0hSkYbnv7JX
~~~

Vite 变量在构建时进入静态资源。生产构建时要用 Wisp-admin 自己的 Issuer 和 Client ID；`admin-center` 的配置只给工作台门户使用。

第一次关联的顺序：

1. 用现有 Wisp-admin 管理员账号和密码登录。
2. 点击“绑定 Authentik”。
3. 在 Authentik 验证后返回 /auth/callback。
4. Wisp 服务端验证 ID Token 并保存绑定。
5. 页面显示“Authentik 已绑定”。

之后，登录页会跳转到 Authentik。若浏览器里 Authentik 会话仍有效，身份中心可以直接回调，不再显示密码输入；会话失效时仍会要求用户登录。绑定前直接走 Authentik 登录会返回“此 Authentik 账号尚未绑定到管理员账号”的提示，这是预期拒绝结果。

自动跳转偏好保存在当前浏览器。更换浏览器或清除站点数据后，需要再触发一次 Authentik 登录。显式退出会清除这个偏好，避免点退出后立刻又被 Authentik 会话带回后台；下次登录需手动点一次 Authentik 入口。

![Spring 配置中添加 Wisp-admin 的 Issuer 与 Client ID](/images/docker/authentik/16-spring-oidc-config.png)

## 构建、部署和验收

后端使用以下命令构建：

~~~bash
mvn -pl im-admin -am clean package -Dmaven.test.skip=true
~~~

构建成功，JAR 在：

~~~text
im-admin/target/im-admin-1.0.0-SNAPSHOT.jar
~~~

这次构建显式跳过了测试，所以只能记录为“编译和打包成功”，不能说测试套件通过。前端 pnpm build 运行 vue-tsc --noEmit 类型检查后完成 Vite 生产构建。

后端代码推送到 Codeup master：

~~~text
74bd3d5 feat: 增加 Authentik 管理员登录与绑定
~~~

你随后在生产部署前后端并反馈功能验收通过。此前做过的生产只读检查：

| 检查 | 结果 |
| --- | --- |
| Authentik OIDC discovery | HTTP 200，Issuer 与服务端配置匹配 |
| Authentik JWKS | HTTP 200，返回签名公钥 |
| Wisp-admin 登录页 | HTTP 200 |
| Wisp-admin /auth/callback | HTTP 200，返回 Vue SPA 页面 |

生产功能最终验收通过是你的确认；当时没有逐条保存浏览器录像或完整 HTTP 请求日志。

## 排错时容易混淆的现象

- **Authentik 登录页没有问密码**：浏览器可能已有 Authentik 会话 Cookie，OIDC 流程复用了已认证会话。
- **Wisp-admin 说账号没有绑定**：身份中心已经确认用户，但 Wisp 数据库没有对应的 Issuer 和 sub 记录。用原管理员登录并先绑定。
- **浏览器拿到 ID Token 不等于 Wisp 登录完成**：Wisp 服务端仍要验证 Token、查本地身份关系并签发自己的 Ticket。
- **证书 CN 和通配覆盖不是一回事**：应检查 SAN；域名解析到服务器仍不足以证明 HTTPS 证书匹配。
- **Compose 项目和 Docker 全局不是一回事**：docker compose up 按当前 Compose 项目操作，不会重新安装服务器上所有容器。
- **PostgreSQL 恢复不等于根因已知**：当前只确认后续初始化成功，之前采取的具体修复没有记录。

## 下次部署核对清单

### Authentik / Nginx

- 在 `/root/authentik` 下操作，先看 `docker compose ps` 再调整服务。
- 宿主机 9000 被 PHP-FPM 占用时，把 Authentik HTTP 端口映射到 127.0.0.1:19000。
- 19000 和 9443 只绑定回环地址；公网通过 Nginx 的 80/443 进入。
- Nginx 修改后执行 sudo nginx -t，通过后再 reload。
- 检查 sso.andart.com.sg 证书 SAN 是否匹配，不凭 sweetme.sg 的 CN 推断覆盖范围。
- 反代保留 Host、X-Forwarded-Proto、X-Forwarded-For，并支持 WebSocket Upgrade。
- 用 discovery URL 检查实际 `issuer`。

### Authentik Provider

- Wisp-admin 使用 slug wisp-chat-admin 和独立 Client ID。
- Client Type 为 Public；前端走 Authorization Code + PKCE。
- 生产回调是 `https://wisp-admin.dermottech.com/auth/callback`；本地回调只供开发。
- admin-center 和 Wisp-admin 的 Client ID 不能互换。
- 绑定成功前不要期待 Authentik 登录直接进入 Wisp 管理页。

### 前端 / 服务端 / 数据库

- 生产构建时提供正确的 VITE_AUTHENTIK_AUTHORITY 和 VITE_AUTHENTIK_CLIENT_ID。
- 服务端用生产 profile 读取 `admin.oidc.issuer` 和 `admin.oidc.client-id`。
- 部署前确认 V18 表结构存在，不在正式库重复手动建表。
- 首次绑定要从已经登录的 Wisp 本地管理员会话发起。
- 绑定后检查 SSO 和原角色；另行检查 Ticket 到期、Authentik 会话失效和用户主动退出。
- 不在 Git、日志或笔记中记录数据库密码、OpenIM secret、Authentik Secret Key、私钥或 IM_DATA_KEY。

## 现在知道的限制

1. Wisp Ticket 有效期是 8 小时。Authentik 禁用用户不会立即撤销已经签发的 Wisp Ticket。
2. 未绑定的 Authentik 身份不会自动创建 Wisp 管理员，第一次关联需要原管理员登录。
3. 自动跳转偏好保存在浏览器本地；换浏览器或清站点数据后需要重新触发一次 Authentik 登录。

## 截图存档

目前能从本机临时附件目录取回的 16 张 Authentik 向导、Provider、回调 URI、门户环境和 Spring 配置截图，已放到 `docs/public/images/docker/authentik/`，并在对应段落中说明。

证书详情的两张截图、Authentik 初始应用列表为空的截图、PostgreSQL 初始化成功的终端截图在本机临时目录中已经找不到。对应文字结论仍记录在上文，没有重画或伪造图片。

## 参考资料


- [Authentik 2026.11 Compose 文件](https://goauthentik.io/version/2026.11/lifecycle/container/compose.yml)
- [Authentik 反向代理配置](https://docs.goauthentik.io/install-config/reverse-proxy/)
- [Authentik OAuth2/OpenID Connect Provider](https://docs.goauthentik.io/add-secure-apps/providers/oauth2/)
- [Authentik Application 配置](https://docs.goauthentik.io/add-secure-apps/applications/)
- [oidc-client-ts 3.5.0 授权码 + PKCE](https://github.com/authts/oidc-client-ts/blob/v3.5.0/docs/protocols/authorization-code-grant-with-pkce.md)
- [Spring Security JWT 验证](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html)
- [Docker Compose up](https://docs.docker.com/reference/cli/docker/compose/up/)
