# 修复 Shell 脚本参数被误判为命令选项

Status: done

Blocked by: 无；远端 CI、固定安装、新进程加载和权限行为验收已通过。既有用户会话需新建或 reload，临时资源清理限制单列如下。

## 目标与范围

用户已要求开始修复 Kettu 内 Pi 的多余审核。
本轮修复已确认的根因：`bash scripts/test-postgres.sh go test -count=1 ...` 将 Go 的 `-count=1` 误认成 Shell 的 `-c`。
修正 Shell 自身选项与脚本参数的边界，保留真正 inline-shell、删除和受保护路径的原有权限判定。
不启用全量 auto-approve，不新增 authorizer，不修改模型、Provider、密钥或现有删除规则。

## 基线与归属

- 源码：`/Users/dbuser/dbwork/x-work/pi-packages`，上游 `gotgenes/pi-packages`。
- 起始 commit：`0b10f192925e8731535b00751bedd4310c458dd9`，开工工作区干净，新建本地 `dev` 分支。
- 当前安装的权限包版本为 `46.1.0`，上游 HEAD 为 `46.1.1`；两者的目标分类文件一致。
- 代码 owner：`packages/pi-permission-system/src/access-intent/bash/wrapper-analysis.ts`。
- 主会话维护 ticket、验收与安装；执行 worker 修改代码、测试及必要工程配置。

## 验收

1. 先在真实 parser/gate 链补回归测试，确认因参数误归属而失败。
2. `bash script.sh ... -count=1`、`bash script.sh -c arg` 不被当成 inline-shell。
3. Shell 自身 `-c`、`-ec`、带选项参数的调用，以及 `--` 的语义保持正确。
4. 删除、包装后的删除、混合命令中的删除及 policy deny 保留现有确认或拒绝行为。
5. 定向测试、受影响包测试、类型和 lint 检查通过；构建在远端 CI 完成并提供 commit、run 和产物证据。
6. 安装固定修复版本后，从实际加载入口复验；新会话和子代理使用修复来源，配置中的其余字段保持一致。

## 执行计划

1. 核实源码、Shell 参数语义和现有测试接缝。
2. worker 按红绿重构修复分类 owner，执行适当检查。
3. 双轴只读评审，主会话复核关键 diff 和行为。
4. 提交、远端 CI 验证、备份并安装固定产物，验收实际加载来源。

## 已有证据

- 当前安装源码的纯分类探针：6 个样本，4 个符合预期、2 个误判，退出码 1；没有执行样本命令。
- 两个失败样本：脚本后的 `-count=1` 和脚本后的 `-c` 被分类为 `opaque-payload`。
- 真实权限日志中普通测试脚本命中 `<opaque-bash-wrapper>`，与探针一致。
- GitHub API 可读；`gh api user --jq .login` 成功。
- `gh repo fork gotgenes/pi-packages --clone=false` 返回 HTTP 403，原因是当前 personal access token 无此权限；尚未创建 fork，不能声称远端构建已运行。
- 浏览器创建 GitHub fork 页面返回 `The browser access host is unavailable`，没有创建页面或改变远端状态。
- `git diff --stat pi-permission-system-v46.1.0..HEAD -- packages/pi-permission-system` 只列文档和 package 版本变化，无运行时代码变化。
- 已派 `fix_shell_arguments` worker 修改分类 owner 与必要测试；主会话没有直接修改代码、测试或工程配置。
- 首轮真实 advisory/parser 回归为 33 项中 9 项失败，分类回归为 450 项中 14 项失败；修复后两文件合计 483/483 通过。
- 主会话提出动态 Shell 参数前缀的真实反例，worker 先复现 35 项中 2 项失败，再修到两文件合计 487/487 通过；后续最终验收见下文。
- 原始测试报告位于 `.scratch/shell-script-arguments/`：`red-advisory.json`、`red-wrapper.json`、`green-targeted.json`、`red-uncertain-options.json`、`green-uncertain-options.json`。
- 主会话执行 `pnpm exec rumdl check AGENTS.md docs/agents/issue-tracker.md .scratch/shell-script-arguments/issues/01-fix-shell-option-boundary.md`，退出码 0，3 个文件无问题。
- worker 已获准仅为 `.github/workflows/ci.yml` 的 push 条件增加 `dev`，复用原有非发布 CI 检查，未运行本机构建。
- 主会话独立运行 `pnpm --filter @gotgenes/pi-permission-system exec vitest run test/access-intent/bash/wrapper-analysis.test.ts test/service/bash-advisory-check.test.ts`，退出码 0，2 个文件、487/487 测试通过。
- 主会话独立运行 `pnpm --filter @gotgenes/pi-permission-system run check`，退出码 0。
- worker 的包级报告 `package-test.json` 记录 6836/6836 测试通过，命令与退出码 0 已通过 `worker-verification.log` 核对。
- 已启动 Standards 只读评审；Spec 轴在实现 worker 结束后并行接续，不超过两个活动子代理。
- worker 首轮局部拆分后新增两条回归，定向测试 489/489 通过；主会话在首轮快照运行全包测试并得到退出码 0，6838/6838 通过，报告为 `main-package-test.json`；这份报告不替代 P1 返工后的验证。
- 第一轮 Standards 发现 P1：被消费的 Shell 选项值若含动态展开，会被 `index += words - 1` 跳过 computed 检查，可能把真实 inline-shell 当普通脚本放行。
- 反例为 `OPTIONS="errexit -c"; bash -o $OPTIONS "printf INLINE_PROBE" -c arg`；评审的真实 Bash 输出证明进入 inline-shell；只执行了打印，不涉及删除。
- 首轮快照未放行；两项 P1 已统一返工，第二轮只复签阻塞项与新增 diff 回归。
- 第一轮 Spec 另发现 P1：`ksh -o -c ...`、`ksh +o -c ...`、`ksh -eo -c ...` 的 `-o` 值可省略，当前补丁无条件消费下一词而漏掉真正的 `-c`。
- 主会话独立执行无副作用的 Bash 动态参数反例和三个 ksh 打印反例，退出码均为 0，并确认 inline 打印实际执行。
- 两条评审去重后共 2 个 P1，已统一交回同一 worker；第二轮仅复签两项阻塞及返工 diff，不新增 P2/P3 范围。
- 本轮质量工具已实际发现：`~/.local/bin/crapper`、`dryer`、`mutator`；最终返工要求补齐最终覆盖率与实际变异验证，不能把扫描当成执行。
- P1 返工的新增回归先得到 42 项中 6 项失败（`p1-red-advisory.json`），再修到 495/495 定向测试通过（`p1-green-targeted.json`），包级报告 `p1-package-test.json` 为 6844/6844 通过。
- 当前冻结源码 blob 为 `c9058454b013124075c25cfa709c9b1fe78d1149`。
- 主会话独立复跑两文件定向测试，退出码 0，495/495 通过。
- Standards 第二轮有限复签通过，两项 P1 均闭合，未发现新增 P0/P1。
- 主会话独立执行当前真实 parser/advisory 的 14 个断言及 6 个真实 Shell 打印反例，退出码 0，14/14 和 6/6 通过，实际删除命令执行数为 0。
- Spec 第二轮有限复签通过，独立 22/22 advisory 判定与 7/7 安全打印符合预期，未闭合 P0/P1 为 0。
- 变异验证发现六个非等价存活变异；worker 仅补五条真实行为回归，生产源码 blob 保持不变，主会话已回读新增断言。

## 最终本地验收

- 主会话运行 `pnpm --filter @gotgenes/pi-permission-system exec vitest run --reporter=json --outputFile=../../.scratch/shell-script-arguments/main-final-package-test.json`，退出码 0，6849/6849 通过、失败 0、跳过 0。
- 最终定向测试为 500/500，通过报告为 `p1-final-targeted.json`，包含在上述主会话全包验证中。
- 主会话独立运行包 `check`、三文件 ESLint、四文件 Biome 和 `git diff --check`，退出码均为 0。
- `crapper`：本轮六个改动函数覆盖率均 100%，CRAP 最高 8.0，低于 10；未扩张重构同文件未修改的函数。
- `dryer`：退出码 0，无相似度 0.8 及以上候选。
- `mutator`：退出码 0，本轮四个扫描函数共 42 killed、0 survived、0 uncovered；主会话回读最终各函数指标为 15、4、10、13 个 killed。
- 变异执行先用一条真实 P1 断言验证源码 hash 变化确实被测试读取，再运行目标行；没有靠修改生产代码、降低门槛或排除存活变异通过。
- 质量证据：`p1-worker-verification.log`、`p1-mutation-executions.jsonl`、`p1-quality/.metrics/` 和 `p1-quality/coverage/lcov.info`。
- Standards 与 Spec 第二轮均通过，生产源码 blob 为 `c9058454b013124075c25cfa709c9b1fe78d1149`。

## 提交与当前交付状态

本地代码修复、回归、静态检查、质量门和双轴评审已完成。
实现已提交在 `dev`：`6b1b8e1598be8bc142798e87ef2e54b02552969c`，提交信息为 `fix(pi-permission-system): 修正脚本参数误触发权限审核`。
本轮首次建立 `dev`；本地 `main` 未并入 `dev` 的提交数为 0，`dev` 现已推送到用户 fork。
先前 GitHub token 创建 fork 的 403 阻塞已解除，远端 CI 已通过；没有用本机构建替代远端 CI，也没有执行发布 workflow。
固定版本已安装，真实 Pi 新进程与主/子加载方式的权限行为已验收。模型、Provider、密钥和原有删除权限规则保持不变。

## 解除远端阻塞

- 用户表示 GitHub 前置条件已处理后，`gh api repos/bigapuyo98-crypto/pi-packages` 实测返回 admin/push 为 true。
- 已添加独立 `fork` remote，保留原 `origin` 指向上游。
- 默认 Git credential helper 未提供凭据，改为本次命令使用 `gh auth git-credential` 后，普通 push 成功，未修改全局凭据配置。
- `dev` 已推送至 fork，构建与安装固定提交为 `9ff9c0eb053b7bd42945e8e6b9d59c71fda25f67`；其后的交付记录提交仅改本文档。
- [CI run 47038193572](https://github.com/bigapuyo98-crypto/pi-packages/actions/runs/47038193572) 已完成，主会话实测 `status=completed`、`conclusion=success`，SHA 与推送提交一致。
- 远端 Typecheck、两个包的 public-types 构建验证、Lint、Test、Real-CLI acceptance 全部通过；Fallow 的 PR/main 限定步骤按现有条件未运行。
- 主会话读回 CI 日志：权限包 6834 passed、15 skipped；15 项为 `filesystem-alias-acceptance.test.ts` 在不具备文件名别名语义的 Linux 文件系统上按原条件跳过，本机 Mac 全包 6849/6849 已覆盖。远端真实 CLI 验收为 2/2 通过。
- workflow 未上传安装产物，GitHub artifacts 查询 `total_count=0`；固定安装使用该已验证提交的源码。
- Actions 权限配置查询返回 403，但已可读取真实运行且 CI 已开始，该管理接口不影响当前验收。
- 未执行发布 workflow；worker 已备份并切换 Pi 的 permission package 来源，主会话独立验收结果见下文。

临时资源清理另有工具范围限制：对本轮创建的 `argv.sh`、`shell-options.mjs`、`p1-probes.mjs` 调用指定的 `codex-safe-rm` 返回退出码 77，提示仓库 `.scratch/` 不在其允许目录中。
没有改用其他删除手段绕过限制；一次性探针和隔离质量目录仍保留在 `.scratch/shell-script-arguments/`，未提交这些生成物。
后续清理以该工具合法覆盖当前目录或用户明确指定其他删除方式为条件；不得扩大清理到既有用户资源。

## 使用与回退边界

已打开的 Pi 会话缓存原扩展，新建会话或执行 `/reload` 后读取固定来源；没有强制重启用户会话，不声称现有 Kettu 会话已经热更新。
未来原生 Pi 角色若新增非空 permission rules，或项目设置显式覆盖扩展，需要重新核对其加载来源；当前实际默认角色不触发旧 npm 自动注入。
回退以安装前备份为参照，仅恢复本轮 packages 与 defaultSubagentOnlyExtensions 差异，保留之后产生的其他设置变更；旧 npm 包未删除。

## 固定安装与实际加载验收

- worker 已将已验证提交安装到 `/Users/dbuser/.pi/agent/local-packages/pi-packages-9ff9c0eb053b7bd42945e8e6b9d59c71fda25f67`，使用 frozen lockfile 与 ignore-scripts 准备依赖，未在本机构建。
- settings 与 permission config 均已备份；备份精确路径和原值 hash 见 `installation-state.json`，未将凭据内容写入证据。
- 主会话独立核查固定 checkout：HEAD 为上述 CI SHA、工作树干净、目标源码 blob 为 `c9058454b013124075c25cfa709c9b1fe78d1149`。
- 主会话用 JSON 语义比较原备份与安装后 settings：仅将旧 npm permission 包扩展禁用，并加入固定子包路径；其余配置及其他包不变，原 permission policy SHA 不变。
- 主会话复跑 `node .scratch/shell-script-arguments/verify-installed-permission.mjs`，退出码 0。真实 Pi 1.7.0 ResourceLoader 使用用户 settings 与 Kettu scratch cwd，加载 23 个扩展；permission 扩展恰好 1 个、错误 0、auto-approve 为 false。
- 主会话从 Kettu scratch 启动真实 `pi --mode rpc --no-session --offline`，发送 `get_commands` 与 `get_state`，两个响应均 success，进程退出码 0、stderr 字节数 0；permission 两条命令的 sourceInfo 均指向固定安装目录，未发起模型调用。
- 子代理消费者核查发现 `pi-subagents@0.90.0` 的前台子会话不继承全局扩展。已有设置接缝 `subagents.defaultSubagentOnlyExtensions` 可指向固定 `src/index.ts`；实际 25 个有效角色中 permission rules 非空为 0，默认 7 个原生 Pi 角色无覆盖，7/7 启动计划可取得唯一固定入口，后台按相同规范化路径去重。
- 本源码仓 `.pi/settings.json` 另有开发用本地权限包；该 cwd 与全局固定来源身份不同。用户 scratch 无项目设置，当前实际加载验收不受影响；不把源码仓加载结果冒充用户普通会话结果。
- worker 已合并 `subagents.defaultSubagentOnlyExtensions`，指向固定权限入口；修改前另存备份，路径与 hash 记于 `installation-state.json`。主会话独立比较最终 settings 与原始备份，只有 packages 两项和该子代理字段变化，其他配置和 policy 未变。
- 主会话独立运行 `node .scratch/shell-script-arguments/verify-installed-child-defaults.mjs`，退出码 0：当前默认 7 个原生 Pi 角色均选择固定入口，后台真实 ResourceLoader 中 ambient 与显式入口合并后恰好 1 份，扩展错误 0。
- 主会话独立运行 `node .scratch/shell-script-arguments/main-runtime-acceptance.mjs` 及同命令附加 `child`，均退出码 0。真实用户策略、Pi SDK 与固定扩展实例经过 session_start、before_agent_start 和 tool_call，各 11/11 service 判定及 11/11 gate 判定符合期望；普通调用 allow，删除和 opaque 调用 ask 并在无 UI 验收环境中 block，显式拒绝目标 deny 并 block。所有样本只进入权限判定，实际命令执行数 0、模型调用数 0。
- 验收探针初次只触发 session_start，advisory 解析器未按生产时序预热，混合命令返回 whole-string 结果；查明 before_agent_start 的初始化契约后修正探针，未修改生产代码或放宽期望。
- 上述会话已发送 session_shutdown 并 dispose，进程正常退出；一次早期仅 dispose 的探针完成断言后仍存活，已按精确本轮 PID 终止，未停止用户进程。
- worker 的隔离前台 session 另通过 9 项 advisory 与 9 项纯 tool_call，结果见 `installed-session-advisory.json`；其一次性目录 `session-agent-45rrjC` 清理也被指定工具以 exit 77 拒绝，保留为清理未完成项，不影响安装。
- 实现源码与已完成双轴评审冻结版本一致。当前实测覆盖新 Pi 进程和实际主/子加载方式；未驱动 Kettu UI，也未启动子代理模型任务，不把这两项记作端到端验收。
