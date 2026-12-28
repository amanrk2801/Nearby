/** The original as the phone sent it. */
export const incomingKey = (photoId: string) => photoId;

/** The processed files. The key is random, so it says nothing about the person. */
export const photoKeys = (storageKey: string) => ({
  large: `${storageKey}/large.jpg`,
  small: `${storageKey}/small.jpg`,
});
