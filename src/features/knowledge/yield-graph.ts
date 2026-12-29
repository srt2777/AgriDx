/** Return to the normal task queue so both paint and React progress
 * updates can run. Priority continuations can starve MessageChannel work. */
export function yieldGraph() {
  return new Promise<void>(resolve => {
    if (typeof MessageChannel === 'undefined') {
      setTimeout(resolve, 0);
      return;
    }
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      port2.close();
      resolve();
    };
    port2.postMessage(null);
  });
}
