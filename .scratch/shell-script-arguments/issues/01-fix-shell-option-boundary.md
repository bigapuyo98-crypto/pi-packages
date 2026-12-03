# 修复 Shell 脚本参数被误判为命令选项

Status: blocked

Blocked by: 远端 CI 需要可写的 fork；当前 GitHub token 创建 fork 返回 403，浏览器控制入口不可用；本地实现和测试不受阻。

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

## 交付状态与阻塞

本地代码修复、回归、静态检查、质量门和双轴评审已完成。
实现已提交在 `dev`：`6b1b8e1598be8bc142798e87ef2e54b02552969c`，提交信息为 `fix(pi-permission-system): 修正脚本参数误触发权限审核`。
本轮首次建立 `dev`；本地 `main` 未并入 `dev` 的提交数为 0，尚未推送任何分支。
远端 CI 为 BLOCKED：当前 GitHub token 创建 `bigapuyo98-crypto/pi-packages` fork 被服务端以 HTTP 403 拒绝，浏览器控制入口不可用。
依据用户要求，未用本机构建替代远端 CI，也未执行发布 workflow。
固定版本尚未安装到 Pi，Kettu 当前运行态为 NOT_DEPLOYED（尚未安装生效）。
本轮没有修改 `~/.pi/agent/settings.json`、模型、Provider、密钥或原有删除权限规则。

临时资源清理另有工具范围限制：对本轮创建的 `argv.sh`、`shell-options.mjs`、`p1-probes.mjs` 调用指定的 `codex-safe-rm` 返回退出码 77，提示仓库 `.scratch/` 不在其允许目录中。
没有改用其他删除手段绕过限制；一次性探针和隔离质量目录仍保留在 `.scratch/shell-script-arguments/`，未提交这些生成物。
后续清理以该工具合法覆盖当前目录或用户明确指定其他删除方式为条件；不得扩大清理到既有用户资源。

## 下一步

需要可写的 `bigapuyo98-crypto/pi-packages` fork，且当前 GitHub 凭据具备该仓库的内容写入、Actions 和 Workflow 权限。
解除后把本地 `dev` 提交推送到 fork，核对远端 CI 终态，再从固定修复 commit 安装本地 package 来源。
安装时备份 settings，禁用原 npm permission 来源的 extension 并加入固定 checkout 的子包路径，避免重复加载；保留其余字段。
新进程中验证真实加载路径、单份扩展、原权限配置及误判/保护反例，再将 ticket 标为 done。
