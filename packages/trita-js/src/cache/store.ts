/**
 * Where a cache keeps its items. It only stores: what is in an item, and whether it is still valid, is up to Trita.js.
 * With several servers it must be shared: otherwise an invalidation does not reach the others.
 */
export interface CacheStore {
  get(key: string): Promise<Uint8Array | undefined>;
  /** After maxAgeSeconds the item may go. Earlier is fine too, such as when the memory is full. */
  set(key: string, item: Uint8Array, maxAgeSeconds: number): Promise<void>;
  /** In milliseconds. One clock for all servers, so that of the store, not Date.now() of a server. */
  getTime(): Promise<number>;
  /** The time of each tag, in the order of tags; undefined for a tag without one. */
  getTagInvalidationTimes(tags: string[]): Promise<(number | undefined)[]>;
  /**
   * Two rules. A later time that a tag has already must stay. And times may only get lost all together, such as when the
   * memory is full: Trita.js notices that, but not that a single one is gone. Those more than maxAgeSeconds before the
   * current time may go.
   */
  setTagInvalidationTime(tags: string[], time: number, maxAgeSeconds: number): Promise<void>;
}
