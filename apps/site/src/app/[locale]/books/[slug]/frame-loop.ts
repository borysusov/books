/** Runs `step` every frame while it returns true; `start` does nothing while it already runs, `stop` ends it. */
export function frameLoop() {
  let id = 0;
  const next = (step: () => boolean) => {
    id = requestAnimationFrame(() => {
      id = 0;
      if (step()) next(step);
    });
  };
  return {
    start(step: () => boolean) {
      if (!id) next(step);
    },
    stop() {
      cancelAnimationFrame(id);
      id = 0;
    },
  };
}
