export const TASKS = {
  search: '搜索', download: '下载歌曲', import: '导入歌单', export: '导出全部歌单',
}
export type TaskId = keyof typeof TASKS
export const TASK_STATES = { idle: '空闲', running: '执行中', success: '成功', failure: '失败' }
export interface Feedback {
  state: keyof typeof TASK_STATES
  detail?: string
}

export function taskText(feedback: Feedback) {
  return TASK_STATES[feedback.state] + (feedback.detail ? ' · ' + feedback.detail : '')
}
