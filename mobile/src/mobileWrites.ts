// Sadece kısa yerel yazmalar sıraya girer. Ağ isteği bu sırayı tutmaz.
export function createMobileWrites() {
  let tail = Promise.resolve();
  let revision = 0;
  const superseded = new Error("Yerel kayıt değişti.");
  function run<T>(operation: () => Promise<T>) {
    const result = tail.then(operation);
    tail = result.then(() => undefined, () => undefined);
    return result;
  }
  return {
    version: () => revision,
    superseded,
    idle: () => tail,
    edit<T>(operation: () => Promise<T>) {
      revision++;
      return run(operation);
    },
    checkpoint<T>(start: number, operation: () => Promise<T>) {
      return run(() => {
        if (revision !== start) throw superseded;
        return operation();
      });
    },
  };
}
