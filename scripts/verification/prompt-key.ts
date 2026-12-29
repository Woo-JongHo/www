export function createPressPrompt(
  evaluate: (expression: string) => Promise<unknown>,
  command: (method: string, params: Record<string, unknown>) => Promise<unknown>,
) {
  return async (key: "Enter" | "Escape", scope = ".session-surface:not([hidden])") => {
    const selector = scope + ' [data-testid="prompt-input"]';
    await evaluate(`(() => {
      const input = document.querySelector(${JSON.stringify(selector)});
      if (!(input instanceof HTMLTextAreaElement) || input.closest('[hidden]') || input.disabled) throw Error('입력창을 사용할 수 없습니다.');
      input.focus();
    })()`);
    const code = key === "Enter" ? 13 : 27;
    await command("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode: code });
    await command("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: code });
  };
}
