# 本地任务跟踪

本地修复任务使用 `.scratch/<feature>/issues/<NN>-<slug>.md`，每项任务一张 ticket。
恢复任务先读目标、范围、状态、验证证据和下一步，再读引用的源码或规格。
状态使用 `in-progress`、`blocked`、`done`；证据记录命令、退出码、数量和产物位置。
上游 GitHub issues 保留为来源，不在本地修复过程中自动创建或更新上游 issue。

当前任务：[修复 Shell 脚本参数误判](../../.scratch/shell-script-arguments/issues/01-fix-shell-option-boundary.md)。
