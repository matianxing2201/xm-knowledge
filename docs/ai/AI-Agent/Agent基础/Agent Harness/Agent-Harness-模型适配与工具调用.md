---
date: 2026-12-25
title: Agent Harness 模型适配与工具调用
tags:
  - AI
  - AI Agent
  - Agent Harness
---

# Agent Harness 模型适配与工具调用

给模型发一句“请用工具计算 5322 加 3109”，第一次回复里可能连数字 `8431` 都没有，只有一个叫 `add` 的工具名和两个参数。这时候，程序该去哪儿找 `add`？

在 [上一篇](./Agent-Harness-概念与组成) 的运行层里，`ModelAdapter.chat()` 负责收发一轮消息。模型提出调用请求后，Harness 把工具名和参数交给 `ToolRegistry.run()`，由它找到本地函数并算出结果。

![工具说明发给模型，模型提出调用请求，注册表查找函数并在本地算出 8431](/images/ai/agent-harness/assets/tool-registry.png)

## 1. 从调用本地函数说起

已知两个数字，直接把它们传给 `add()` 就能算出结果。

```python
def add(num1: float, num2: float) -> float:
    return num1 + num2

print(add(5322, 3109))  # 8431
```

模型提出工具调用请求时，程序拿到的工具名是字符串 `"add"`。即使它和函数同名，Python 也不会自动把这个字符串当成函数。最简单的办法是用字典把名字和函数对应起来。

```python
functions = {"add": add}
name = "add"
arguments = {"num1": 5322, "num2": 3109}

function = functions[name]  # 按名称取出函数
print(function(**arguments))  # 相当于 add(num1=5322, num2=3109)
```

工具注册表把查找和调用这两步封装进了 `run()`。同一张表里还可以保存查时间的函数。

```python
from app.blueprints.agent_harness.harness_skeleton.tools import build_tool_registry

registry = build_tool_registry()
print(registry.run("add", {"num1": 5322, "num2": 3109}))  # 8431
print(registry.run("get_current_time", {}))  # 当前系统时间
```

调用方知道工具名，就可以查表执行。模型要从多个工具里选出合适的一个，还需要知道每个工具的用途和参数。这份说明由 `registry.get_tool_list()` 生成，再由模型适配器随用户问题一起发给模型。

## 2. 封装模型适配器

### 2.1 一轮对话需要传什么

打开 `app/blueprints/agent_harness/harness_skeleton/model_interface.py`。先看调用方需要知道的部分。

```python
class ChatModel(Protocol):
    def chat(
        self,
        messages: list[ChatCompletionMessageParam],
        tools: list[ChatCompletionToolParam],
    ) -> ChatCompletionAssistantMessageParam: ...
```

| 参数或返回值 | 本例中的内容 |
| --- | --- |
| `messages` | 系统指令、用户的问题，以及已有的模型回复和工具结果 |
| `tools` | 当前可用的工具说明，比如加法需要两个数字 |
| 返回值 | 一条助手消息，可能包含回答文本，也可能包含 `tool_calls` |

`Protocol` 描述调用方需要的方法。这里的 `...` 表示省略方法实现。只要 `ModelAdapter` 提供了签名兼容的 `chat()`，即使没有显式继承 `ChatModel`，类型检查器也能把它当作 `ChatModel` 使用。

项目约定使用 OpenAI 的消息格式。换用另一种协议的模型时，适配器需要把输入和返回值转换到双方各自能识别的格式。

### 2.2 创建客户端和发送请求

`agent_harness/config.py` 通过自身所在目录定位同级的 `.env`。第一次配置时，把该目录的 `.env.example` 复制为 `.env`，填入支持工具调用的模型服务信息。

| 配置项 | 代码中的用途 |
| --- | --- |
| `AGENT_HARNESS_BASE_URL` | `config.base_url` 指定请求发往哪个服务 |
| `AGENT_HARNESS_API_KEY` | `config.api_key` 用于身份认证 |
| `AGENT_HARNESS_MODEL` | `config.model_name` 指定每次请求使用的模型 |

`model_adapter.py` 把创建客户端和发送消息分开了。

```python
class ModelAdapter:
    def __init__(self, config: HarnessConfig):
        self.client = OpenAI(
            base_url=config.base_url,
            api_key=config.api_key,
        )
        self.model_name = config.model_name

    def chat(
        self,
        messages: list[ChatCompletionMessageParam],
        tools: list[ChatCompletionToolParam],
    ) -> ChatCompletionAssistantMessageParam:
        response = self.client.chat.completions.create(
            model=self.model_name,
            messages=messages,
            tools=tools,
            temperature=0.2,
        )
        return cast(
            ChatCompletionAssistantMessageParam,
            response.choices[0].message.model_dump(exclude_none=True),
        )
```

执行 `adapter = ModelAdapter(config)` 时，实例保存客户端和模型名。调用 `adapter.chat(messages, tools)` 时，程序才把这次的对话和工具说明发出去。同一个适配器可以连续调用多次，每轮要带哪些历史消息由调用方决定。

最后几行可以拆开读。

```python
message = response.choices[0].message
data = message.model_dump(exclude_none=True)
reply = cast(ChatCompletionAssistantMessageParam, data)
```

1. `choices[0]` 取第一条候选回复。保留整条 `message`，才能同时看到文本和工具调用请求。
2. `model_dump()` 把 SDK 响应对象转换为字典。假如 `content` 是 `None`，`exclude_none=True` 会省略这个键，所以读取时常用 `reply.get("content")`。
3. `cast()` 只向类型检查器说明这份数据按哪种类型使用。运行时 `reply` 和 `data` 指向同一个字典，字段是否正确仍取决于原始数据。

## 3. 封装工具注册表

### 3.1 用工具名找到函数

在 `tool_registry.py` 中，每个注册表实例都有自己的字典。

```python
class ToolRegistry:
    def __init__(self):
        self._tools: dict[str, dict[str, Any]] = {}

    def register(
        self,
        name: str,
        function: Callable[..., Any],
        description: str,
        parameters: FunctionParameters,
    ) -> None:
        self._tools[name] = {
            "function": function,
            "description": description,
            "parameters": parameters,
        }
```

执行 `registry.register(...)` 时，Python 会把 `registry` 自动传给第一个参数 `self`。因此 `self._tools[name] = ...` 修改的是这一个实例的字典。再创建一个 `ToolRegistry()`，新实例里的字典仍然为空。开头的下划线表示这个属性供类内部使用。

外层字典按工具名查找，内层字典保存工具信息。同一张表里注册两次同名工具，后一次赋值会覆盖前一次。

`Callable[..., Any]` 表示这里能放一个可调用对象。`...` 允许注册表接收不同签名的函数，`Any` 表示不限定返回值类型。实际传参还得遵守每个函数自己的定义。

```python
function = add          # 保存函数，暂时没有计算
result = function(2, 3) # 调用函数，result 等于 5
```

如果注册时写成 `function=add(2, 3)`，Python 会先算出 `5`，注册表存下的就是整数。等到执行工具时，程序会尝试像调用函数一样调用这个整数。

### 3.2 把本地字典整理成工具说明

`get_tool_list()` 从每条记录里取出模型需要的字段。

```python
def get_tool_list(self) -> list[ChatCompletionToolParam]:
    tool_list: list[ChatCompletionToolParam] = []
    for name, tool in self._tools.items():
        tool_list.append({
            "type": "function",
            "function": {
                "name": name,
                "description": tool["description"],
                "parameters": tool["parameters"],
            },
        })
    return tool_list
```

循环走到加法工具时，`.items()` 给出一对键和值，分别赋给 `name` 和 `tool`。这时 `name` 是字符串 `"add"`，`tool` 是 `self._tools["add"]`。每次 `append()` 都往列表末尾添加一份说明。

两处代码都写了 `"function"`，取出来的东西却不同。

| 表达式 | 取到的值 | 能做什么 |
| --- | --- | --- |
| `self._tools["add"]["function"]` | Python 函数 `add` | 在本地执行加法 |
| `tools[1]["function"]` | 包含名称、用途、参数说明的字典 | 序列化后发给模型 |

这里的 `tools` 是 `registry.get_tool_list()` 返回的列表。下标 `1` 来自当前注册顺序。真正执行工具时按名称查找，这样即使调整注册顺序，`"add"` 仍会找到对应的函数。

### 3.3 用参数字典调用函数

```python
def run(self, name: str, arguments: dict[str, Any]) -> Any:
    tool = self._tools.get(name)
    if tool is None:
        return {"error": f"没有注册名为 {name} 的工具"}

    try:
        return tool["function"](**arguments)
    except Exception as error:
        return {"error": str(error)}
```

把开头那次加法代进去，最后一行调用可以逐步展开。

```python
arguments = {"num1": 5322, "num2": 3109}
function = self._tools["add"]["function"]

# 下面三种写法执行相同的加法
function(**arguments)
function(num1=5322, num2=3109)
add(num1=5322, num2=3109)
```

`**` 把字典的键展开为关键字参数名，把值传给对应参数。换成时间工具，`get_current_time(**{})` 就等同于 `get_current_time()`。

## 4. 在 tools.py 中注册工具

回到第一节调用的 `build_tool_registry()`。下面只保留加法工具，方便看清函数签名和参数说明的对应关系。

```python
from app.blueprints.agent_harness.harness_skeleton.tool_registry import ToolRegistry

def add(num1: float, num2: float) -> float:
    return num1 + num2

registry = ToolRegistry()
registry.register(
    name="add",
    function=add,
    description="计算两个数字的和。",
    parameters={
        "type": "object",
        "properties": {
            "num1": {"type": "number", "description": "第一个数字"},
            "num2": {"type": "number", "description": "第二个数字"},
        },
        "required": ["num1", "num2"],
    },
)
```

`name="add"` 是对外公布的名称，`function=add` 是本地函数。两者可以不同。例如把名称改成 `"sum_numbers"`，模型就要请求 `sum_numbers`，注册表查到后仍然执行 Python 的 `add`。

参数名的处理方式不同。这里用 JSON Schema 描述一个对象，`properties` 列出字段，`number` 允许整数或小数，`required` 指明两个字段都要提供。注册表直接把收到的键传给函数，没有重命名这一步。

```python
print(registry.run("add", {"num1": 2, "num2": 3}))  # 5
print(registry.run("add", {"a": 2, "b": 3}))        # 返回含 error 的字典
print(registry.run("multiply", {}))                 # 没有注册名为 multiply 的工具
```

第二次能找到函数，但展开后相当于 `add(a=2, b=3)`。Python 找不到名为 `a` 的形参，抛出 `TypeError`，由 `run()` 捕获。第三次在查表时就返回了，根本没有调用函数。

还有一种情况很容易漏掉。传入 `{"num1": "2", "num2": "3"}` 时，当前实现会得到字符串 `"23"`。Python 对两个字符串执行的是拼接。这里的 `float` 类型提示不会自动转换数据，`run()` 也没有用 Schema 校验入参。

## 5. 把模型回复交给注册表

### 5.1 从 tool_calls 取出参数

`parameters` 写在工具说明里，描述允许传哪些字段。`arguments` 出现在模型回复里，装着这一次调用的具体值。下面模拟一条模型回复，可以接着上一节直接运行。

```python
import json

call = {
    "id": "call_01",
    "type": "function",
    "function": {
        "name": "add",
        "arguments": '{"num1": 5322, "num2": 3109}',
    },
}

function = call["function"]
arguments = json.loads(function["arguments"])
result = registry.run(function["name"], arguments)
print(result)  # 8431
```

注意 `arguments` 外层的单引号。模型返回的是一段 JSON 字符串，`json.loads()` 将它解析成 Python 字典，随后 `**arguments` 才能展开。如果 JSON 格式有误，异常会发生在解析这一步，还没进入 `run()`。

### 5.2 发起一次真实的模型请求

配置好专题的 `.env` 后，可以单独运行下面的代码。它只请求模型一次，便于观察第一次回复。

```python
import json

from openai.types.chat import ChatCompletionUserMessageParam
from app.blueprints.agent_harness.config import config
from app.blueprints.agent_harness.harness_skeleton import ModelAdapter, build_tool_registry

registry = build_tool_registry()
adapter = ModelAdapter(config)
reply = adapter.chat(
    messages=[
        ChatCompletionUserMessageParam(
            role="user",
            content="请调用 add 工具计算 5322 加 3109。",
        )
    ],
    tools=registry.get_tool_list(),
)

print(reply)
for call in reply.get("tool_calls", []):
    if call["type"] == "function":
        function = call["function"]
        arguments = json.loads(function["arguments"] or "{}")
        print(call["id"], registry.run(function["name"], arguments))
```

如果只有文本回复，循环就不会执行。这个适配器没有强制模型调用工具。即使回复里写着“8431”，也要看循环里有没有打印调用 ID 和本地结果，才能判断加法函数是否真的执行过。

如果一句话里同时要求查时间和做加法，模型可能一次返回多个调用。工具名决定执行哪个函数，调用 ID 则用来区分每一次请求。即使连续两次调用 `add`，也能用各自的 ID 把结果对应回去。

此时程序已经拿到了本地结果。要让模型据此组织自然语言回答，还要把原始助手消息和带有对应 `tool_call_id` 的工具结果加入历史，再发起下一轮请求。这部分由项目里的 `AgentHarness.run()` 负责。

## 小结

1. `ModelAdapter.chat()` 每次返回一条完整的助手消息。只取 `content` 会漏掉工具请求。
2. `register()` 保存函数本身，`get_tool_list()` 提取模型需要的说明，`run()` 按名称找到函数并执行。
3. `parameters` 描述参数结构，`arguments` 提供本次调用的值。解析 JSON 后，字典的键要和函数形参对应。
4. 排查调用问题时，先看模型有没有返回 `tool_calls`，再看注册表能否找到函数，最后核对参数名和实际值的类型。
