---
date: 2026-12-17
title: Flutter 离线推送接入与实现
description: 以 WispChat 的 Flutter 客户端为例，记录 Firebase、FCM、OpenIM 离线推送的配置、实现和验收要点
tags:
  - App
  - Flutter
  - Firebase
  - FCM
  - OpenIM
  - 离线推送
---

# 从 FCM 到聊天页：Flutter 离线推送怎么工作

如果你第一次接触移动端离线推送，先把聊天消息和通知分开理解：OpenIM 负责保存、同步聊天记录，FCM 负责提醒设备。下面按 WispChat 的实际实现，依次看配置、token、前后台处理和通知点击。

## 聊天同步和离线推送的区别

聊天内容和通知分别由不同链路处理：

| 名称 | 可以把它理解成 | 在 WispChat 中的职责 |
| --- | --- | --- |
| 聊天消息 | 正式保存的信件 | OpenIM 保存和同步消息历史 |
| FCM 推送 | 提醒用户“有新信件”的门铃 | App 在后台时让手机显示提醒 |
| FCM token | 当前安装实例的投递地址 | 服务端用它找到这台设备 |
| 通知内容 | 手机通知卡片上的标题、正文和附加数据 | 系统展示提醒；附加数据帮助 App 找到会话 |

通知卡片出现时，OpenIM 历史同步可能还在进行；聊天记录更新也不能说明系统曾显示通知。用户点击卡片后，App 会向 OpenIM 同步消息。聊天历史以同步结果为准，推送负责提醒和提供会话跳转信息。

## 一条推送经过哪些角色

一条推送从服务端到手机，经过六步：

1. App 向操作系统申请通知权限，并向 Firebase 取得 FCM token。
2. App 登录后把 token 绑定到当前业务账号。
3. OpenIM 收到新消息。App 在前台时，客户端直接决定是否显示应用内横幅。
4. App 在后台时，服务端根据账号和设备 token 请求 FCM 发送通知。
5. FCM 将消息交给 Android 或 APNs/iOS，系统决定如何展示通知卡片。
6. 用户点击卡片，App 根据附加数据打开会话，再同步聊天历史。

当前项目对应的流程如下：

```mermaid
flowchart LR
  A[Firebase 配置] --> B[请求系统通知权限]
  B --> C[获取 FCM token]
  C --> D[登录后调用 /push/bind]
  E[OpenIM 收到消息] --> F{App 是否在前台}
  F -->|是| G[过滤后显示应用内横幅]
  F -->|否| H[服务端发送 FCM 通知]
  H --> I[系统通知栏显示]
  I --> J[点击通知]
  J --> K[打开聊天或处理来电]
```

这里有四个参与者：

- Flutter 客户端：申请权限、取得并绑定 token、处理前台消息和通知点击。
- 业务服务端：知道哪个账号拥有哪些设备，决定何时给哪个 token 发通知。
- Firebase/FCM：接收服务端请求，再把通知送往设备。
- Android/iOS 系统：负责通知权限、渠道、声音、横幅和锁屏展示。

远程推送由服务端调用 FCM 发起，Flutter 客户端负责准备设备 token 并处理通知。项目目前的 Android 通知使用 FCM 和 Google Play 服务，没有接入华为、小米、OPPO、vivo 等厂商推送通道，因此没有 Google Play 服务的设备不在当前 Android 推送覆盖范围内。

## 第一步：看懂依赖各自负责什么

当前 `pubspec.yaml` 中，与推送最相关的依赖如下：

| 依赖 | 当前版本约束 | 它解决的问题 |
| --- | --- | --- |
| `firebase_core` | `^5.1.0` | 建立 Firebase 与 Flutter 应用之间的基础连接 |
| `firebase_messaging` | `^17.0.1` | 取得 FCM token、接收消息、处理通知点击 |
| `flutter_local_notifications` | `^22.3.3` | 创建本地通知、设置渠道、响应本地通知点击及取消 Android 来电通知 |
| `flutter_openim_sdk` | `3.8.3+hotfix.15` | 提供即时消息、离线消息同步和消息监听 |

FCM 负责远程投递，本地通知插件负责 App 创建的本地通知，OpenIM 负责聊天消息。FCM 插件不会替 App 完成账号与设备绑定，也不会自动把通知点击路由到聊天页面。

以上版本来自当前项目的 `pubspec.lock`。升级插件时，要查看它要求的 Flutter 版本和原生 Android/iOS 配置是否有变化。

添加或更新依赖后执行：

```bash
flutter pub get
```

## 第二步：把 Firebase 项目和 App 对上

Firebase 需要分别登记 Android 和 iOS 应用。登记时的 Android 包名要与项目的 `applicationId` 一致，iOS Bundle ID 也要与 Xcode 项目一致。若开发和生产使用不同的 Firebase 应用，两套配置也要分别准备好。

当前 Flutter 层通过 `--dart-define-from-file` 读取配置，由 `AppConfig` 生成 `FirebaseOptions`。Android 原生层还使用 Google Services Gradle 插件和 `android/app/google-services.json`，让原生 FCM 能读取对应的 Firebase 项目配置。

有两类容易混淆的凭据：

- 客户端 Firebase 配置：用于让 App 连接正确的 Firebase 项目，会随应用包分发。它不是服务端私钥。
- Firebase Admin Service Account JSON：服务端调用 FCM 发送消息时使用的高权限凭据，只能放在服务端安全环境中。

FCM token 也属于设备标识信息，不要把完整 token 写进普通调试日志或提交到代码仓库。

## 第三步：权限和通知渠道分别管什么

### Android 通知权限

Android 13 及以上需要在运行时向用户申请通知权限。项目在 Manifest 声明 `POST_NOTIFICATIONS`，客户端还需要在合适的时机请求授权。权限被用户拒绝时，服务端即使成功发送，系统也可能不展示普通通知。

### Android 通知渠道

渠道是 Android 对一类通知的设置入口。用户可以单独调整这类通知的声音、重要程度、锁屏显示和横幅行为。当前项目预先创建消息、语音来电和视频来电渠道：

- 消息：`wispchat_messages_v2`
- 语音来电：`wispchat_call_voice_v2`
- 视频来电：`wispchat_call_video_v2`

渠道在原生 `MainActivity.ensureNotificationChannels()` 和 Flutter 初始化中都要使用相同 ID。声音资源放在 `android/app/src/main/res/raw/`，release 构建通过 `res/raw/keep.xml` 保留所需资源。

渠道首次创建后，Android 会记住用户的选择。之后即使代码把声音改了，已安装设备上的旧渠道也未必跟着改变。排查时要同时看 App 配置和手机的“应用通知”设置；需要迁移渠道时，通常要使用新的渠道 ID。

### iOS 通知权限与 APNs

iOS 上，FCM 通过 APNs 把推送交给 Apple 设备。Firebase 中的 Bundle ID 必须与 Xcode 工程一致，Apple Developer 中要启用 Push Notifications，签名也要带上对应 APNs 环境 entitlement。项目的 Debug entitlement 使用 development，Release entitlement 使用 production；`Info.plist` 声明了 `remote-notification` 后台模式。

当前代码先等待 APNs token 就绪，再读取 FCM token。发给业务接口 `/push/bind` 的是 Firebase Messaging 返回的 FCM token，不是 APNs 原生 token。

## 第四步：启动时初始化前后台处理

App 启动时，`main.dart` 在 `runApp` 前注册后台消息入口：

```dart
@pragma('vm:entry-point')
Future<void> handleFirebaseBackgroundMessage(RemoteMessage message) async {
  await cancelAndroidCallNotification(message.data);
}

FirebaseMessaging.onBackgroundMessage(handleFirebaseBackgroundMessage);
```

后台入口写成顶层函数，是因为后台消息可能在独立执行环境中处理；`@pragma('vm:entry-point')` 则告诉 release 编译过程保留这个入口，避免它被 tree shaking 移除。当前处理器只处理 `CALL_CANCEL`，移除对应 Android 来电通知；普通聊天通知不是在这个函数里创建的。

`PushCoordinator` 初始化 Firebase Core、Firebase Messaging 和 `flutter_local_notifications`。推送环境参数缺失，或构建关闭 `ENABLE_PUSH_NOTIFICATIONS` 时，推送状态会显示为未配置，但不应阻断用户登录和聊天。

通知是否显示，受三层设置共同影响：

1. 账号内的提醒设置：用户是否在 WispChat 里开启消息提醒。
2. 操作系统授权：用户是否允许 WispChat 发通知。
3. Android 渠道设置：该类别的通知是否允许声音、横幅和锁屏显示。

最终展示还受系统权限和 Android 渠道控制。App 内的提醒设置只控制应用自己的逻辑。项目在用户打开通知设置时再请求系统授权。

## 第五步：理解 token 生命周期和账号绑定

FCM token 是当前安装实例的设备地址，而且可能刷新。客户端需要在首次登录后绑定，并在 token 更新时重新登记。当前流程是：

1. 用户登录并完成主页初始化后，检查应用提醒开关和系统授权。
2. iOS 等待 APNs token 就绪，然后读取 FCM token。
3. 用户已登录且 token 存在时，调用 `/push/bind` 把设备绑定到业务账号。
4. 监听 token 刷新，拿到新 token 后重新绑定。
5. 绑定失败后按 5 秒、15 秒、45 秒重试；App 回到前台时再检查授权和 token。

接口示例：

```http
POST /push/bind
Authorization: Bearer <业务访问令牌>
Content-Type: application/json

{"token":"<FCM token>"}
```

客户端启动后可能重复提交同一个 token，绑定接口应支持安全的重复调用。推送注册失败时，用户仍应能登录和收发消息。

项目按既有约定使用业务接口绑定 token，没有同时调用 OpenIM SDK 的推送注册接口。接入时应先问清楚服务端目前以哪套登记为准，避免一台设备出现两份不同步的绑定状态。

## 第六步：区分前台横幅和后台系统通知

### App 在前台

前台普通消息由 OpenIM 消息流触发。客户端检查消息目标、发送者、账号提醒开关、个人黑名单、会话免打扰状态和当前打开的会话，再决定是否显示 `IncomingMessageBanner`。横幅显示 4 秒，点击后进入对应会话。

为避免“FCM 通知”和“App 内横幅”重复出现，项目关闭 FlutterFire 的前台 alert、badge 和 sound 展示选项。Android 通过原生 MethodChannel 播放消息声音；iOS 用 `flutter_local_notifications` 播放声音，同时关闭本地通知的 alert 和 banner。

前台代码按 `clientMsgID` 或 `eventId` 去重，内存中最多保留最近 100 个 ID。启动时虽然会读取 `SharedPreferences` 中的历史 ID，但当前没有找到写入逻辑，因此 App 重启后的持久化去重还未实现。客户端也没有“几秒内只提醒一次”的时间冷却逻辑。

### App 在后台或已锁屏

服务端发送 FCM notification payload 后，由手机系统展示普通后台通知。当前 `handleFirebaseBackgroundMessage` 只处理 `CALL_CANCEL`，不负责创建聊天通知。data-only 消息需要客户端代码自行处理；系统不会像处理含 notification 字段的消息那样自动创建可见卡片。

payload 中，`notification` 提供系统通知卡片的标题和正文，`data` 携带点击后路由所需的信息。服务端还要分别设置 Android 和 APNs 的声音、渠道等平台字段。

```json
{
  "message": {
    "token": "<FCM token>",
    "notification": {
      "title": "WispChat",
      "body": "You have a new message."
    },
    "data": {
      "eventId": "<push event id>",
      "clientMsgID": "<OpenIM client message id>",
      "sendID": "<sender OpenIM user ID>",
      "groupID": "",
      "sessionType": "<OpenIM session type>"
    },
    "android": {
      "priority": "high",
      "notification": {
        "channel_id": "wispchat_messages_v2",
        "sound": "voice_default"
      }
    },
    "apns": {
      "headers": {
        "apns-push-type": "alert",
        "apns-priority": "10"
      },
      "payload": {
        "aps": {
          "sound": "voice_default.caf"
        }
      }
    }
  }
}
```

Android 消息渠道 ID 是 `wispchat_messages_v2`，消息提示音是 `voice_default`。语音和视频来电分别使用 `wispchat_call_voice_v2`、`wispchat_call_video_v2`，当前两者都使用 `video_default`。iOS 对应的声音资源是 `voice_default.caf` 和 `video_default.caf`。

## 第七步：点击通知后，先路由再同步

通知点击可能发生在三种时机：

- App 已经在后台：监听 `FirebaseMessaging.onMessageOpenedApp`。
- 用户通过通知冷启动 App：读取 `getInitialMessage()`。
- 用户点了本地通知：读取本地通知的 launch details。

收到点击数据后，App 可能还在登录页，或者主页和会话列表尚未初始化。项目会先暂存点击信息，等主页就绪再继续路由。普通聊天按 `sessionType`、`sendID`、`groupID` 找会话；来电邀请交给 `IncomingCallSignalService` 核验状态后处理，取消事件则清除相应通知。

FCM 通知和 OpenIM 历史同步异步进行。用户打开页面时，最新消息可能还没从服务器拉下来。项目新增了 `onSyncServerFinish` 事件：OpenIM 完成同步后，聊天页重新读取当前会话历史；如果首次加载尚未结束，就等它完成后再读一次。代码已加入，仍需安装新构建，在真机上从锁屏通知进入聊天页验证。

## 第八步：遇到“没收到”时沿链路定位

横幅没有显示时，沿着推送链路逐项检查：

1. 设备是否允许显示？ 检查系统通知权限、Android 渠道、勿扰模式和锁屏设置。
2. 客户端有没有 token？ 检查 Firebase 初始化、iOS APNs token 是否就绪、通知授权状态。
3. token 有没有绑定到正确账号？ 查看客户端 `/push/bind` 请求及服务端设备记录。
4. 服务端有没有尝试发送？ 查服务端日志、发送时间和 FCM 返回的 message ID。客户端拿到 token 并不能证明服务端发过通知。
5. FCM 发给了哪台设备？ 确认发送使用的是这台设备当前有效的 token，而不是旧 token。
6. 系统收到后怎么处理？ 检查 Android 渠道 ID、声音资源、通知 tag，以及 iOS 的 APNs 配置。
7. 通知点击后数据是否新鲜？ 分别确认点击事件到达、会话路由成功、OpenIM 历史同步完成。

记录发生时间、系统版本、App 前后台状态、token 是否刷新、服务端请求结果和通知渠道。对照这些信息，可以判断问题出在发送、投递、系统展示还是 App 路由。

## 常见误解

### “短时间里第二条通知被客户端限流了吗？”

客户端没有按时间间隔抑制后台通知的逻辑，前台只按消息 ID 去重。后台节流要看服务端策略、FCM 投递和系统通知行为。Firebase 的 collapsible message 用于合并仍在等待投递的消息，不能设置两条通知之间的固定间隔。notification 消息也有折叠行为；相同的通知 tag 可能让新通知替换当前卡片。排查时要看服务端实际 payload、发送日志和设备通知记录。

### “FCM 返回成功，为什么通知没横幅？”

FCM 接受发送请求后，手机仍可能不显示横幅。Android 用户可以关闭渠道声音或横幅，系统权限、勿扰模式和省电策略也会影响展示。iOS 还要检查通知授权和 APNs 环境。排查时先看设备设置，再对照服务端发送记录。

### “从最近任务划掉或强行停止后，为什么收不到？”

Android 在系统设置中强行停止 App，或 iOS 用户从应用切换器划掉 App 后，后台消息处理可能要等用户重新打开 App 才恢复。测试前后台推送时，区分“退到后台”“进程被系统回收”和“用户强行停止/划掉”，它们不是同一种状态。

### “推送到达了，聊天内容为什么还旧？”

系统通知只是提醒。点击后 App 要执行通知路由，并等待 OpenIM 同步完成，再刷新当前会话历史。若新消息只在重新进入聊天页后出现，重点检查点击路由是否触发了会话同步，以及 `onSyncServerFinish` 后的刷新是否执行。

## 构建与验证

开发环境运行：

```bash
flutter run --dart-define-from-file=config/env/development.json
```

Google Play release AAB：

```bash
flutter build appbundle --release --dart-define-from-file=config/env/production.json
```

发布前确认推送开关和 Firebase App 配置对应目标环境。服务端私钥不要打进 AAB。

## 参考资料

- Firebase Flutter 配置：[Get started with Firebase in Flutter](https://firebase.google.com/docs/flutter/setup)
- FlutterFire 消息接收：[Receive messages in Flutter apps](https://firebase.google.com/docs/cloud-messaging/flutter/receive)
- Android FCM 消息处理：[Receive messages on Android](https://firebase.google.com/docs/cloud-messaging/android/receive)
- FCM collapsible message：[Collapsible message types](https://firebase.google.com/docs/cloud-messaging/customize-messages/collapsible-message-types)
- FCM 消息有效期：[Set the lifespan of a message](https://firebase.google.com/docs/cloud-messaging/customize-messages/setting-message-lifespan)
- Firebase 服务端凭据：[Set up a trusted environment](https://firebase.google.com/docs/cloud-messaging/server-environment)
- 本地通知插件：[flutter_local_notifications on pub.dev](https://pub.dev/packages/flutter_local_notifications)
- OpenIM 离线推送指南：[Offline push integration](https://github.com/openimsdk/docs/blob/main/content/en/docs/guides/integration/offline-push.mdx)
- 当前项目实现：`lib/features/push/push_coordinator.dart`、`lib/features/push/push_background_message_handler.dart`、`lib/features/push/data/backend_push_gateway.dart`、`lib/data/im/openim_sdk_gateway.dart`、`lib/features/chat/chat_page.dart`、`android/app/src/main/AndroidManifest.xml`、`android/app/src/main/kotlin/com/novachat/nova_im/MainActivity.kt`、`ios/Runner/Info.plist`、`ios/Runner/RunnerDebug.entitlements`、`ios/Runner/RunnerRelease.entitlements`。
