// Kept free of runtime dependencies so the sandboxed preload can import it.
/** Channel names. Every renderer → main call goes through one of these. */
export const IPC = {
  engineStatus: 'engine:status',
  engineDetect: 'engine:detect',
  engineSetBinary: 'engine:setBinary',
  enginePickBinary: 'engine:pickBinary',
  engineAnalyse: 'engine:analyse',
  engineCancel: 'engine:cancel',
  engineResult: 'engine:result',
  engineProgress: 'engine:progress',
  engineJobDone: 'engine:jobDone',
  chesscomArchives: 'chesscom:archives',
  chesscomMonth: 'chesscom:month',
  tablebaseProbe: 'tablebase:probe',
  llmRephrase: 'llm:rephrase',
  settingsGet: 'settings:get',
  settingsSet: 'settings:set',
  settingsSetApiKey: 'settings:setApiKey',
  appOpenExternal: 'app:openExternal',
  appSaveFile: 'app:saveFile',
  appInfo: 'app:info',
} as const;
