// Sound that arrives as bytes, in lumps of any size, cut into even pieces: what a program writes to its output,
// made into what the model is given. The bytes are 16-bit samples, the low byte first.

/**
 * Gives a taker of bytes that hands `hear` each `size` samples as soon as they have all arrived.
 * @param {number} size
 * @param {(piece: Int16Array) => void} hear
 * @returns {(bytes: Buffer) => void}
 */
export function pieces(size, hear) {
  const want = size * 2;
  /** @type {Buffer} */
  let kept = Buffer.alloc(0);
  return (bytes) => {
    kept = kept.length ? Buffer.concat([kept, bytes]) : bytes;
    let at = 0;
    for (; kept.length - at >= want; at += want) {
      // A copy of its own: the bytes may start anywhere, and what is handed on must not change after.
      const piece = new Int16Array(size);
      for (let i = 0; i < size; i++) piece[i] = kept.readInt16LE(at + i * 2);
      hear(piece);
    }
    kept = kept.subarray(at);
  };
}
