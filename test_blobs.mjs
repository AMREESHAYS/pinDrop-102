// In-memory stand-in for @netlify/blobs: etags plus onlyIfNew / onlyIfMatch,
// which is everything the functions rely on. Not a test file itself.
export function mockBlobs(mock) {
  const stores = new Map(); // name -> Map<key, { value, etag }>
  let etags = 0;
  const state = { stores, lag: 0 }; // lag: ms of random latency, so parallel requests really interleave
  const wait = () => (state.lag ? new Promise((r) => setTimeout(r, Math.random() * state.lag)) : undefined);
  mock.module("@netlify/blobs", {
    exports: {
      getStore: ({ name }) => {
        if (!stores.has(name)) stores.set(name, new Map());
        const m = stores.get(name);
        const read = (k, o) => {
          const e = m.get(k);
          if (!e) return null;
          return o?.type === "json" ? JSON.parse(e.value) : e.value;
        };
        return {
          get: async (k, o) => (await wait(), read(k, o)),
          getWithMetadata: async (k, o) => {
            await wait();
            return m.has(k) ? { data: read(k, o), etag: m.get(k).etag, metadata: {} } : null;
          },
          list: async () => ({ blobs: [...m].map(([key, e]) => ({ key, etag: e.etag })), directories: [] }),
          set: async (k, v, o = {}) => {
            await wait();
            const cur = m.get(k);
            if (o.onlyIfNew && cur) return { modified: false };
            if (o.onlyIfMatch && cur?.etag !== o.onlyIfMatch) return { modified: false };
            const etag = `e${++etags}`;
            m.set(k, { value: v, etag });
            return { modified: true, etag };
          },
          delete: async (k) => void m.delete(k),
        };
      },
    },
  });
  return state;
}
