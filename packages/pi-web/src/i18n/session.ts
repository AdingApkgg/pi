import type { MessageTuple } from "@/lib/i18n";

/**
 * Session list, transcript, composer, panels, branch UI and the HTML export.
 * `[en, zh-CN, zh-TW]`. Tool names, model ids, paths and agent output are data
 * and never go through here.
 */
export const sessionMessages = {
  /* ---------------------------------------------------------------------- */
  /* Shared status / badge labels                                            */
  /* ---------------------------------------------------------------------- */
  "session.status.current": ["current", "当前", "目前"],
  "session.status.error": ["error", "错误", "錯誤"],
  "session.status.cancelled": ["cancelled", "已取消", "已取消"],
  "session.status.noOutput": ["(no output)", "（无输出）", "（無輸出）"],

  /* ---------------------------------------------------------------------- */
  /* Sidebar                                                                 */
  /* ---------------------------------------------------------------------- */
  "session.sidebar.openSessions": ["Open sessions", "打开会话列表", "開啟工作階段列表"],
  "session.sidebar.newSession": ["New session", "新建会话", "新增工作階段"],
  "session.sidebar.newSessionHint": [
    "New session (Ctrl+Alt+N)",
    "新建会话 (Ctrl+Alt+N)",
    "新增工作階段 (Ctrl+Alt+N)",
  ],
  "session.sidebar.searchSessions": ["Search sessions", "搜索会话", "搜尋工作階段"],
  "session.sidebar.clearSearch": ["Clear search", "清除搜索", "清除搜尋"],
  "session.sidebar.emptyNoSessions": [
    "No sessions yet. Create one to get started.",
    "还没有会话。创建一个开始吧。",
    "還沒有工作階段。建立一個開始吧。",
  ],
  "session.sidebar.emptyNoMatch": [
    "No sessions match.",
    "没有匹配的会话。",
    "沒有符合的工作階段。",
  ],
  "session.sidebar.archivedCount": ["{count} archived", "{count} 个已归档", "{count} 個已封存"],
  "session.sidebar.sessionName": ["Session name", "会话名称", "工作階段名稱"],
  "session.sidebar.inputBadge": ["input", "输入", "輸入"],
  "session.sidebar.inputHint": ["Waiting for your input", "等待你的输入", "等待你的輸入"],
  "session.sidebar.running": ["Running", "运行中", "執行中"],
  "session.sidebar.subagentsActive": ["Subagents active", "子代理活动中", "子代理活動中"],
  "session.sidebar.sessionActions": ["Session actions", "会话操作", "工作階段操作"],
  "session.sidebar.rename": ["Rename", "重命名", "重新命名"],
  "session.sidebar.unpin": ["Unpin", "取消置顶", "取消釘選"],
  "session.sidebar.pin": ["Pin", "置顶", "釘選"],
  "session.sidebar.fork": ["Fork", "分叉", "分叉"],
  "session.sidebar.archive": ["Archive", "归档", "封存"],
  "session.sidebar.sessionId": ["Session id", "会话 ID", "工作階段 ID"],
  "session.sidebar.sessionPath": ["Session path", "会话路径", "工作階段路徑"],
  "session.sidebar.idCopied": ["Id copied", "ID 已复制", "ID 已複製"],
  "session.sidebar.pathCopied": ["Path copied", "路径已复制", "路徑已複製"],
  "session.sidebar.timeMinutes": ["{n}m", "{n}分", "{n}分"],
  "session.sidebar.timeHours": ["{n}h", "{n}时", "{n}時"],
  "session.sidebar.timeDays": ["{n}d", "{n}天", "{n}天"],

  /* ---------------------------------------------------------------------- */
  /* Transcript                                                              */
  /* ---------------------------------------------------------------------- */
  "session.transcript.loadEarlier": ["Load earlier messages", "加载更早的消息", "載入更早的訊息"],
  "session.transcript.compacting": ["Compacting context…", "正在压缩上下文…", "正在壓縮上下文…"],
  "session.transcript.jumpToLatest": ["Jump to latest", "跳到最新", "跳到最新"],
  "session.transcript.startHeading": ["Start the conversation", "开始对话", "開始對話"],
  "session.transcript.startHintPrefix": [
    "Type a prompt below. Use ",
    "在下方输入提示。使用 ",
    "在下方輸入提示。使用 ",
  ],
  "session.transcript.startHintCommands": [" for commands, ", " 调用命令，", " 呼叫命令，"],
  "session.transcript.startHintFiles": [" for files.", " 引用文件。", " 引用檔案。"],
  "session.transcript.contextCompacted": ["Context compacted", "上下文已压缩", "上下文已壓縮"],
  "session.transcript.branchSummary": ["Branch summary", "分支摘要", "分支摘要"],
  "session.transcript.attachedFilesOne": [
    "Attached {count} file: {files}",
    "附加了 {count} 个文件：{files}",
    "附加了 {count} 個檔案：{files}",
  ],
  "session.transcript.attachedFilesMany": [
    "Attached {count} files: {files}",
    "附加了 {count} 个文件：{files}",
    "附加了 {count} 個檔案：{files}",
  ],
  "session.transcript.attachmentAlt": ["attachment", "附件", "附件"],
  "session.transcript.generatedAlt": ["generated", "生成的图片", "產生的圖片"],
  "session.transcript.redactedReasoning": [
    "[redacted reasoning]",
    "[推理内容已隐藏]",
    "推理內容已隱藏",
  ],
  "session.transcript.modelError": [
    "The model returned an error.",
    "模型返回了错误。",
    "模型回傳了錯誤。",
  ],
  "session.transcript.reasoning": ["Reasoning", "推理", "推理"],
  "session.transcript.thinking": ["Thinking", "思考中", "思考中"],
  "session.transcript.runningToolPrefix": ["Running ", "正在运行 ", "正在執行 "],
  "session.transcript.tokensInOut": [
    "{input} in · {output} out",
    "输入 {input} · 输出 {output}",
    "輸入 {input} · 輸出 {output}",
  ],
  "session.transcript.secondsShort": ["{n}s", "{n}秒", "{n}秒"],
  "session.transcript.steer": ["steer", "插话", "插話"],
  "session.transcript.queued": ["queued", "队列中", "佇列中"],
  "session.transcript.removeAttachment": ["Remove attachment", "移除附件", "移除附件"],

  /* ---------------------------------------------------------------------- */
  /* Composer                                                                */
  /* ---------------------------------------------------------------------- */
  "session.composer.maxReferences": [
    "At most {max} session references per message",
    "每条消息最多引用 {max} 个会话",
    "每則訊息最多引用 {max} 個工作階段",
  ],
  "session.composer.maxImages": [
    "At most {max} images per message",
    "每条消息最多 {max} 张图片",
    "每則訊息最多 {max} 張圖片",
  ],
  "session.composer.imageTooLarge": [
    "{name} is too large ({size} MB, max {max} MB)",
    "{name} 过大（{size} MB，上限 {max} MB）",
    "{name} 過大（{size} MB，上限 {max} MB）",
  ],
  "session.composer.sendFailed": ["Send failed", "发送失败", "傳送失敗"],
  "session.composer.compactFailed": ["Compact failed", "压缩上下文失败", "壓縮上下文失敗"],
  "session.composer.compactionFinished": [
    "Compaction finished",
    "压缩上下文完成",
    "壓縮上下文完成",
  ],
  "session.composer.editHint": [
    "Editing from here — sending starts a new branch at this message.",
    "从此处编辑——发送将在此消息处创建新分支。",
    "從此處編輯——傳送將在此訊息處建立新分支。",
  ],
  "session.composer.dismissEditHint": ["Dismiss edit hint", "关闭编辑提示", "關閉編輯提示"],
  "session.composer.removeReference": [
    "Remove reference {title}",
    "移除引用 {title}",
    "移除引用 {title}",
  ],
  "session.composer.shellPlaceholder": ["Shell command…", "Shell 命令…", "Shell 命令…"],
  "session.composer.steerOrQueuePlaceholder": [
    "Steer or queue a message…",
    "插话或加入队列…",
    "插話或加入佇列…",
  ],
  "session.composer.placeholder": [
    "Message the agent…  (/ commands, @ files, # sessions, ! shell)",
    "给代理发消息…（/ 命令，@ 文件，# 会话，! shell）",
    "給代理發訊息…（/ 命令，@ 檔案，# 工作階段，! shell）",
  ],
  "session.composer.message": ["Message", "消息", "訊息"],
  "session.composer.attachImage": ["Attach image", "附加图片", "附加圖片"],
  "session.composer.steer": ["Steer", "插话", "插話"],
  "session.composer.queue": ["Queue", "队列", "佇列"],
  "session.composer.running": ["running", "运行中", "執行中"],
  "session.composer.usageTitle": [
    "{used} / {limit} tokens",
    "{used} / {limit} token",
    "{used} / {limit} token",
  ],
  "session.composer.moreActions": ["More actions", "更多操作", "更多操作"],
  "session.composer.compactContext": ["Compact context", "压缩上下文", "壓縮上下文"],
  "session.composer.stop": ["Stop", "停止", "停止"],
  "session.composer.runShellCommand": ["Run shell command", "运行 shell 命令", "執行 shell 命令"],
  "session.composer.send": ["Send", "发送", "傳送"],
  "session.composer.runInShell": ["Run in shell", "在 shell 中运行", "在 shell 中執行"],
  "session.composer.shellFooterExcluded": [
    "Runs in the session shell and is excluded from the context (!! prefix) · Enter to run",
    "在会话 shell 中运行，且不计入上下文（!! 前缀）· Enter 运行",
    "在工作階段 shell 中執行，且不計入上下文（!! 前綴）· Enter 執行",
  ],
  "session.composer.shellFooter": [
    "Runs in the session shell · Enter to run",
    "在会话 shell 中运行 · Enter 运行",
    "在工作階段 shell 中執行 · Enter 執行",
  ],
  "session.composer.footer": [
    "Enter to send · Shift+Enter for a new line · !cmd runs in the shell · {cwd}",
    "Enter 发送 · Shift+Enter 换行 · !cmd 在 shell 中运行 · {cwd}",
    "Enter 傳送 · Shift+Enter 換行 · !cmd 在 shell 中執行 · {cwd}",
  ],

  /* ---------------------------------------------------------------------- */
  /* Dialog host (agent questions / permission requests)                     */
  /* ---------------------------------------------------------------------- */
  "session.dialog.answerFailed": [
    "The agent could not receive the answer",
    "代理未能收到回答",
    "代理未能收到回答",
  ],
  "session.dialog.noOptions": ["No options offered.", "没有可选选项。", "沒有可選選項。"],
  "session.dialog.permissionTitle": ["Permission requested", "请求权限", "請求權限"],
  "session.dialog.inputTitle": ["Agent input", "代理输入", "代理輸入"],
  "session.dialog.allow": ["Allow", "允许", "允許"],
  "session.dialog.submit": ["Submit", "提交", "提交"],

  /* ---------------------------------------------------------------------- */
  /* Model picker                                                            */
  /* ---------------------------------------------------------------------- */
  "session.modelPicker.selectModel": ["Select model", "选择模型", "選擇模型"],
  "session.modelPicker.searchModels": ["Search models", "搜索模型", "搜尋模型"],
  "session.modelPicker.noModels": ["No models", "没有模型", "沒有模型"],
  "session.modelPicker.thinking": ["thinking", "思考", "思考"],
  "session.modelPicker.reasoningEffort": ["Reasoning effort", "思考强度", "思考強度"],

  /* ---------------------------------------------------------------------- */
  /* Tool card                                                               */
  /* ---------------------------------------------------------------------- */
  "session.toolCard.outputAlt": ["tool output", "工具输出", "工具輸出"],
  "session.toolCard.running": ["Running…", "运行中…", "執行中…"],

  /* ---------------------------------------------------------------------- */
  /* App shell                                                               */
  /* ---------------------------------------------------------------------- */
  "session.appShell.closePanel": ["Close panel", "关闭面板", "關閉面板"],
  "session.appShell.openPanel": ["Open panel", "打开面板", "開啟面板"],

  /* ---------------------------------------------------------------------- */
  /* HTML export (branch-utils)                                              */
  /* ---------------------------------------------------------------------- */
  "session.export.title": [
    "{name} — pi-web export",
    "{name} — pi-web 导出",
    "{name} — pi-web 匯出",
  ],
  "session.export.statsLine": [
    "{turns} turns · {messages} messages · {input} in / {output} out tokens · {cacheRead} cache read · {cost}",
    "{turns} 轮 · {messages} 条消息 · 输入 {input} / 输出 {output} token · 缓存读取 {cacheRead} · {cost}",
    "{turns} 輪 · {messages} 則訊息 · 輸入 {input} / 輸出 {output} token · 快取讀取 {cacheRead} · {cost}",
  ],
  "session.export.messagesCount": ["{count} messages", "{count} 条消息", "{count} 則訊息"],
  "session.export.project": ["Project: ", "项目：", "專案："],
  "session.export.session": ["Session", "会话", "工作階段"],
  "session.export.model": ["model {model}", "模型 {model}", "模型 {model}"],
  "session.export.exported": ["Exported {date}", "导出于 {date}", "匯出於 {date}"],
  "session.export.footer": ["Exported from pi-web", "由 pi-web 导出", "由 pi-web 匯出"],
  "session.export.toolResult": ["Tool result", "工具结果", "工具結果"],
  "session.export.contextCompaction": ["Context compaction", "上下文压缩", "上下文壓縮"],
  "session.export.toolCall": ["Tool call · {name}", "工具调用 · {name}", "工具呼叫 · {name}"],
  "session.export.tokensInOut": [
    "{input} in / {output} out",
    "输入 {input} / 输出 {output}",
    "輸入 {input} / 輸出 {output}",
  ],
  "session.export.emptyResponse": ["(empty response)", "（空响应）", "（空回應）"],
  "session.export.emptyBranch": ["(empty branch)", "（空分支）", "（空分支）"],
  "session.export.branchRequired": ["branch is required", "必须填写分支名", "必須填寫分支名"],
  "session.export.branchInvalidStart": [
    "branch may not start with '-' or '.'",
    "分支名不能以 '-' 或 '.' 开头",
    "分支名不能以 '-' 或 '.' 開頭",
  ],
  "session.export.branchInvalid": [
    "invalid branch name: {branch}",
    "无效的分支名：{branch}",
    "無效的分支名：{branch}",
  ],

  /* ---------------------------------------------------------------------- */
  /* Execution card / message actions                                        */
  /* ---------------------------------------------------------------------- */
  "session.executionCard.moreLines": ["+{count} lines", "+{count} 行", "+{count} 行"],
  "session.executionCard.truncated": ["Output truncated.", "输出已截断。", "輸出已截斷。"],
  "session.executionCard.outputAlt": ["command output", "命令输出", "命令輸出"],
  "session.messageActions.actions": ["Message actions", "消息操作", "訊息操作"],
  "session.messageActions.forkFromHere": ["Fork from here", "从此处分叉", "從此處分叉"],
  "session.messageActions.editFromHere": ["Edit from here", "从此处编辑", "從此處編輯"],

  /* ---------------------------------------------------------------------- */
  /* Stats popover                                                           */
  /* ---------------------------------------------------------------------- */
  "session.stats.trigger": ["Session statistics", "会话统计", "工作階段統計"],
  "session.stats.tok": ["{count} tok", "{count} token", "{count} token"],
  "session.stats.heading": ["Session stats", "会话统计", "工作階段統計"],
  "session.stats.noModel": ["No model", "无模型", "無模型"],
  "session.stats.messages": ["Messages", "消息", "訊息"],
  "session.stats.userTurns": ["User turns", "用户轮次", "使用者輪次"],
  "session.stats.toolCalls": ["Tool calls", "工具调用", "工具呼叫"],
  "session.stats.tokensIn": ["Tokens in", "输入 token", "輸入 token"],
  "session.stats.tokensOut": ["Tokens out", "输出 token", "輸出 token"],
  "session.stats.cacheRead": ["Cache read", "缓存读取", "快取讀取"],
  "session.stats.cacheWrite": ["Cache write", "缓存写入", "快取寫入"],
  "session.stats.totalTokens": ["Total tokens", "总 token", "總 token"],
  "session.stats.context": ["Context", "上下文", "上下文"],

  /* ---------------------------------------------------------------------- */
  /* Subagents                                                               */
  /* ---------------------------------------------------------------------- */
  "session.subagents.runningCount": ["{count} running", "{count} 个运行中", "{count} 個執行中"],
  "session.subagents.countOne": ["{count} subagent", "{count} 个子代理", "{count} 個子代理"],
  "session.subagents.countMany": ["{count} subagents", "{count} 个子代理", "{count} 個子代理"],
  "session.subagents.list": ["Subagents", "子代理", "子代理"],
  "session.subagents.toolCount": ["{count} tools", "{count} 次工具调用", "{count} 次工具呼叫"],
  "session.subagents.title": ["Subagent", "子代理", "子代理"],
  "session.subagents.tokenCount": ["{count} tokens", "{count} token", "{count} token"],
  "session.subagents.loadingTranscript": ["Loading transcript…", "正在加载记录…", "正在載入記錄…"],
  "session.subagents.noSessionFile": [
    " (no session file recorded for this subagent)",
    "（未记录此子代理的会话文件）",
    "（未記錄此子代理的工作階段檔案）",
  ],
  "session.subagents.noMessages": ["No messages recorded yet.", "尚未记录消息。", "尚未記錄訊息。"],

  /* ---------------------------------------------------------------------- */
  /* Tree navigator                                                          */
  /* ---------------------------------------------------------------------- */
  "session.tree.branchesOne": ["{count} branch", "{count} 个分支", "{count} 個分支"],
  "session.tree.branchesMany": ["{count} branches", "{count} 个分支", "{count} 個分支"],
  "session.tree.tree": ["Tree", "树", "樹"],
  "session.tree.noTree": ["No tree", "无树", "無樹"],
  "session.tree.trigger": ["Session tree", "会话树", "工作階段樹"],
  "session.tree.triggerTitle": [
    "Session tree (forks and branches)",
    "会话树（分叉与分支）",
    "工作階段樹（分叉與分支）",
  ],
  "session.tree.entriesOffPath": [
    "{nodes} entries · {branches} off-path",
    "{nodes} 个条目 · {branches} 个不在当前路径",
    "{nodes} 個項目 · {branches} 個不在目前路徑",
  ],
  "session.tree.noEntries": ["No entries yet.", "暂无条目。", "尚無項目。"],
  "session.tree.hint": [
    "Click an entry to rewind to it. Dimmed entries are on other branches.",
    "点击条目可回退到该处。变暗的条目位于其他分支。",
    "點擊項目可回退到該處。變暗的項目位於其他分支。",
  ],

  /* ---------------------------------------------------------------------- */
  /* Worktree switcher                                                       */
  /* ---------------------------------------------------------------------- */
  "session.worktree.openSessionFailed": [
    "Could not open session: {error}",
    "无法打开会话：{error}",
    "無法開啟工作階段：{error}",
  ],
  "session.worktree.removeConfirm": [
    "Remove worktree {path}? Uncommitted changes block removal.",
    "移除工作树 {path}？未提交的更改会阻止移除。",
    "移除工作樹 {path}？未提交的變更會阻止移除。",
  ],
  "session.worktree.removed": ["Worktree removed", "工作树已移除", "工作樹已移除"],
  "session.worktree.branchCreated": [
    "Branch {name} created",
    "分支 {name} 已创建",
    "分支 {name} 已建立",
  ],
  "session.worktree.ready": [
    "Worktree for {name} ready",
    "{name} 的工作树已就绪",
    "{name} 的工作樹已就緒",
  ],
  "session.worktree.gitWorktrees": ["Git worktrees", "Git 工作树", "Git 工作樹"],
  "session.worktree.loading": ["Loading worktrees…", "正在加载工作树…", "正在載入工作樹…"],
  "session.worktree.notRepo": [
    "Not inside a git repository.",
    "不在 git 仓库中。",
    "不在 git 儲存庫中。",
  ],
  "session.worktree.none": ["No worktrees.", "没有工作树。", "沒有工作樹。"],
  "session.worktree.locked": ["locked", "已锁定", "已鎖定"],
  "session.worktree.sessionsOne": ["{count} session", "{count} 个会话", "{count} 個工作階段"],
  "session.worktree.sessionsMany": ["{count} sessions", "{count} 个会话", "{count} 個工作階段"],
  "session.worktree.openInNewSession": [
    "Open in new session",
    "在新会话中打开",
    "在新工作階段中開啟",
  ],
  "session.worktree.removeOne": [
    "Remove worktree {path}",
    "移除工作树 {path}",
    "移除工作樹 {path}",
  ],
  "session.worktree.lockedTitle": ["Worktree is locked", "工作树已锁定", "工作樹已鎖定"],
  "session.worktree.removeTitle": ["Remove worktree", "移除工作树", "移除工作樹"],
  "session.worktree.formHint": [
    "New worktree: a branch is created from HEAD when it does not exist.",
    "新建工作树：分支不存在时将从 HEAD 创建。",
    "新建工作樹：分支不存在時將從 HEAD 建立。",
  ],
  "session.worktree.branchPlaceholder": [
    "branch name, e.g. feature/login",
    "分支名，例如 feature/login",
    "分支名，例如 feature/login",
  ],
  "session.worktree.branchLabel": ["Branch for new worktree", "新工作树的分支", "新工作樹的分支"],
  "session.worktree.create": ["Create", "创建", "建立"],

  /* ---------------------------------------------------------------------- */
  /* Extension UI bar                                                        */
  /* ---------------------------------------------------------------------- */
  "session.extui.copied": [
    "Extension text copied to the clipboard",
    "扩展文本已复制到剪贴板",
    "擴充功能文字已複製到剪貼簿",
  ],
  "session.extui.copyFailed": [
    "Could not copy the extension text",
    "无法复制扩展文本",
    "無法複製擴充功能文字",
  ],
  "session.extui.section": ["Extension status", "扩展状态", "擴充功能狀態"],
  "session.extui.copyPasteTitle": [
    "Copy the text the extension asked to paste",
    "复制扩展要求粘贴的文本",
    "複製擴充功能要求貼上的文字",
  ],
  "session.extui.copyEditorTitle": [
    "Copy the editor text set by the extension",
    "复制扩展设置的编辑器文本",
    "複製擴充功能設定的編輯器文字",
  ],
  "session.extui.copyText": ["Copy text", "复制文本", "複製文字"],
  "session.extui.dismissNotice": ["Dismiss notice", "关闭通知", "關閉通知"],
  "session.extui.hide": ["Hide", "隐藏", "隱藏"],
  "session.extui.copyExtensionText": ["Copy extension text", "复制扩展文本", "複製擴充功能文字"],
  "session.extui.closeWidget": ["Close {name}", "关闭 {name}", "關閉 {name}"],

  /* ---------------------------------------------------------------------- */
  /* Files panel                                                             */
  /* ---------------------------------------------------------------------- */
  "session.files.saved": ["Saved", "已保存", "已儲存"],
  "session.files.deleteConfirm": ["Delete {path}?", "删除 {path}？", "刪除 {path}？"],
  "session.files.emptyDirectory": ["Empty directory", "空目录", "空目錄"],
  "session.files.selectFile": [
    "Select a file to view it.",
    "选择一个文件以查看。",
    "選擇一個檔案以檢視。",
  ],
  "session.files.removedOnDisk": [
    "File was removed on disk",
    "文件已从磁盘移除",
    "檔案已從磁碟移除",
  ],
  "session.files.watchError": ["Watch error", "监视出错", "監看錯誤"],
  "session.files.autoReloadOn": [
    "Auto-reload on change: on",
    "更改时自动重载：开",
    "變更時自動重新載入：開",
  ],
  "session.files.autoReloadOff": [
    "Auto-reload on change: off",
    "更改时自动重载：关",
    "變更時自動重新載入：關",
  ],
  "session.files.truncatedTitle": [
    "File is truncated; saving would overwrite it",
    "文件已截断；保存将覆盖原文件",
    "檔案已截斷；儲存將覆寫原檔",
  ],
  "session.files.binaryFile": [
    "Binary file — download it or open it with another application.",
    "二进制文件——请下载或用其他应用程序打开。",
    "二進位檔案——請下載或用其他應用程式開啟。",
  ],
  "session.files.partialLoaded": [
    "Only the first {size} is loaded — saving is disabled.",
    "仅加载了前 {size}——保存已禁用。",
    "僅載入了前 {size}——儲存已停用。",
  ],
  "session.files.tooLarge": [
    "This file is {size}. Only the first {loaded} can be previewed.",
    "此文件大小为 {size}。仅能预览前 {loaded}。",
    "此檔案大小為 {size}。僅能預覽前 {loaded}。",
  ],
  "session.files.openInEditor": ["Open in editor", "在编辑器中打开", "在編輯器中開啟"],

  /* ---------------------------------------------------------------------- */
  /* Git panel                                                               */
  /* ---------------------------------------------------------------------- */
  "session.git.notRepo": ["Not a git repository", "不是 git 仓库", "不是 git 儲存庫"],
  "session.git.clean": ["Working tree clean", "工作区无更改", "工作樹無變更"],
  "session.git.staged": ["staged", "已暂存", "已暫存"],
  "session.git.loadingDiff": ["Loading diff…", "正在加载差异…", "正在載入差異…"],

  /* ---------------------------------------------------------------------- */
  /* Terminal panel                                                          */
  /* ---------------------------------------------------------------------- */
  "session.terminal.processExited": ["[process exited]", "[进程已退出]", "[處理程序已結束]"],
  "session.terminal.processExitedWithCode": [
    "[process exited with code {code}]",
    "[进程已退出，退出码 {code}]",
    "[處理程序已結束，結束碼 {code}]",
  ],
  "session.terminal.closed": ["[terminal closed]", "[终端已关闭]", "[終端機已關閉]"],
  "session.terminal.connectionLost": ["[connection lost]", "[连接已断开]", "[連線已中斷]"],
  "session.terminal.close": ["Close terminal", "关闭终端", "關閉終端機"],
  "session.terminal.new": ["New terminal", "新建终端", "新增終端機"],
  "session.terminal.none": ["No terminal open. ", "没有打开的终端。", "沒有開啟的終端機。"],
  "session.terminal.open": ["Open terminal", "打开终端", "開啟終端機"],

  /* ---------------------------------------------------------------------- */
  /* Debug panel                                                             */
  /* ---------------------------------------------------------------------- */
  "session.debug.copied": [
    "Copied {count} events",
    "已复制 {count} 个事件",
    "已複製 {count} 個事件",
  ],
  "session.debug.clipboardUnavailable": ["Clipboard unavailable", "剪贴板不可用", "剪貼簿無法使用"],
  "session.debug.title": ["Debug", "调试", "偵錯"],
  "session.debug.lastSeq": [
    "{count}/{limit} · last seq {seq}",
    "{count}/{limit} · 最后序号 {seq}",
    "{count}/{limit} · 最後序號 {seq}",
  ],
  "session.debug.follow": ["Follow", "跟随", "跟隨"],
  "session.debug.toggleState": ["Toggle state JSON", "切换状态 JSON", "切換狀態 JSON"],
  "session.debug.stateTitle": ["Agent state JSON", "代理状态 JSON", "代理狀態 JSON"],
  "session.debug.copyJson": ["Copy as JSON", "复制为 JSON", "複製為 JSON"],
  "session.debug.noEvents": [
    "No events recorded yet for this session.",
    "此会话尚未记录事件。",
    "此工作階段尚未記錄事件。",
  ],
  "session.debug.noState": ["No AgentState yet.", "尚无代理状态。", "尚無代理狀態。"],

  /* ---------------------------------------------------------------------- */
  /* File previews                                                           */
  /* ---------------------------------------------------------------------- */
  "session.previews.openPdfFailed": [
    "Could not open PDF: {error}",
    "无法打开 PDF：{error}",
    "無法開啟 PDF：{error}",
  ],
  "session.previews.renderPageFailed": [
    "Could not render page {page}: {error}",
    "无法渲染第 {page} 页：{error}",
    "無法渲染第 {page} 頁：{error}",
  ],
  "session.previews.previousPage": ["Previous page", "上一页", "上一頁"],
  "session.previews.page": ["Page", "页码", "頁碼"],
  "session.previews.nextPage": ["Next page", "下一页", "下一頁"],
  "session.previews.zoomOut": ["Zoom out", "缩小", "縮小"],
  "session.previews.zoomIn": ["Zoom in", "放大", "放大"],
  "session.previews.loadingPdf": ["Loading PDF…", "正在加载 PDF…", "正在載入 PDF…"],
  "session.previews.converting": ["Converting document…", "正在转换文档…", "正在轉換文件…"],
  "session.previews.openDocFailed": [
    "Could not open document: {error}",
    "无法打开文档：{error}",
    "無法開啟文件：{error}",
  ],
  "session.previews.loadSvgFailed": [
    "Could not load SVG: {error}",
    "无法加载 SVG：{error}",
    "無法載入 SVG：{error}",
  ],

  /* ---------------------------------------------------------------------- */
  /* Transcript minimap / unread badge                                       */
  /* ---------------------------------------------------------------------- */
  "session.minimap.overview": ["Transcript overview", "对话概览", "對話概覽"],
  "session.minimap.jumpTo": [
    "Jump to {kind} message {index}",
    "跳到第 {index} 条{kind}消息",
    "跳到第 {index} 則{kind}訊息",
  ],
  "session.minimap.kindUser": ["User", "用户", "使用者"],
  "session.minimap.kindAssistant": ["Assistant", "助手", "助理"],
  "session.minimap.kindTool": ["Tool", "工具", "工具"],
  "session.minimap.kindError": ["Error", "错误", "錯誤"],
  "session.minimap.kindSystem": ["System", "系统", "系統"],
  "session.unread.one": ["{count} new event", "{count} 个新事件", "{count} 個新事件"],
  "session.unread.many": ["{count} new events", "{count} 个新事件", "{count} 個新事件"],
  "session.unread.srOne": ["new event", "个新事件", "個新事件"],
  "session.unread.srMany": ["new events", "个新事件", "個新事件"],

  /* ---------------------------------------------------------------------- */
  /* Routes: session list and session page                                   */
  /* ---------------------------------------------------------------------- */
  "session.sessions.chooseDirectory": [
    "Choose a directory first",
    "请先选择一个目录",
    "請先選擇一個目錄",
  ],
  "session.sessions.directoryMissing": [
    "Directory does not exist: {path}",
    "目录不存在：{path}",
    "目錄不存在：{path}",
  ],
  "session.sessions.workingDirectory": ["Working directory", "工作目录", "工作目錄"],
  "session.sessions.browseDirectories": ["Browse directories", "浏览目录", "瀏覽目錄"],
  "session.sessions.browse": ["Browse", "浏览", "瀏覽"],
  "session.sessions.useDirectory": ["Use this directory", "使用此目录", "使用此目錄"],
  "session.sessions.start": ["Start", "开始", "開始"],
  "session.sessions.intro": [
    "Sessions live under the omp agent directory and are grouped by project. The agent runs on the server with your omp credentials and settings.",
    "会话保存在 omp 代理目录下，并按项目分组。代理在服务器上运行，使用你的 omp 凭据和设置。",
    "工作階段儲存在 omp 代理目錄下，並依專案分組。代理在伺服器上執行，使用你的 omp 憑據和設定。",
  ],
  "session.sessions.searchPlaceholder": [
    "Search sessions  (Ctrl+K)",
    "搜索会话  (Ctrl+K)",
    "搜尋工作階段  (Ctrl+K)",
  ],
  "session.sessions.empty": [
    "No sessions yet for this filter.",
    "没有符合此筛选条件的会话。",
    "沒有符合此篩選條件的工作階段。",
  ],
  "session.sessions.running": ["running", "运行中", "執行中"],
  "session.session.notFound": ["Session not found", "会话未找到", "找不到工作階段"],
  "session.session.loadFailed": ["Failed to load session", "加载会话失败", "載入工作階段失敗"],
  "session.session.deleteConfirm": [
    'Delete session "{name}"? This removes its transcript file.',
    "删除会话“{name}”？这将移除其记录文件。",
    "刪除工作階段「{name}」？這將移除其記錄檔案。",
  ],
  "session.session.navigationCancelled": ["Navigation cancelled", "已取消导航", "已取消導覽"],
  "session.session.forked": ["Forked into a new session", "已分叉到新会话", "已分叉到新工作階段"],
  "session.session.locateFailed": [
    "Could not locate this message in the session tree",
    "无法在会话树中定位此消息",
    "無法在工作階段樹中定位此訊息",
  ],
  "session.session.editCancelled": ["Edit cancelled", "已取消编辑", "已取消編輯"],
  "session.session.streaming": ["streaming", "流式输出中", "串流輸出中"],
  "session.session.compacting": ["compacting", "压缩中", "壓縮中"],
  "session.session.exportSession": ["Export session", "导出会话", "匯出工作階段"],
  "session.session.exportHtml": ["Export HTML", "导出 HTML", "匯出 HTML"],
  "session.session.downloadHtml": ["Download HTML", "下载 HTML", "下載 HTML"],
  "session.session.toggleDebug": ["Toggle debug panel", "切换调试面板", "切換偵錯面板"],
  "session.session.debugPanel": ["Debug panel", "调试面板", "偵錯面板"],
  "session.session.deleteSession": ["Delete session", "删除会话", "刪除工作階段"],
  "session.session.loadEarlierTurns": ["Load earlier turns", "加载更早的轮次", "載入更早的輪次"],
  "session.session.unavailable": ["Session unavailable.", "会话不可用。", "工作階段無法使用。"],

  /* ---------------------------------------------------------------------- */
  /* Keyboard shortcut labels (lists-store)                                  */
  /* ---------------------------------------------------------------------- */
  "session.shortcuts.newSession": ["New session", "新建会话", "新增工作階段"],
  "session.shortcuts.focusSearch": ["Focus search", "聚焦搜索", "聚焦搜尋"],
  "session.shortcuts.stopGenerating": ["Stop generating", "停止生成", "停止生成"],
} satisfies Record<string, MessageTuple>;

export type SessionMessageKey = keyof typeof sessionMessages;
