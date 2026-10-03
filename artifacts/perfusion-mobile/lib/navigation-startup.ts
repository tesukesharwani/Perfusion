/**
 * Device-directory refreshes on activity resume must not unmount navigation:
 * document pickers pause the app while booking forms hold unsaved local state.
 * Initial checks still block a new account from entering the app prematurely.
 */
export function navigationStartupState(
  userId: string | null,
  readyUserId: string | null,
  loading: boolean,
  waitingForCallbackDevice: boolean,
) {
  const readyAccount = !userId
    ? null
    : !loading && !waitingForCallbackDevice
      ? userId
      : readyUserId;
  return {
    readyUserId: readyAccount,
    showWelcome: loading || (waitingForCallbackDevice && readyAccount !== userId),
  };
}