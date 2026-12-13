export type EmbeddedDocument = {
  id: string;
  text: string;
  embedding: number[];
  metadata?: Record<string, unknown>;
};
export type RankedDocument = EmbeddedDocument & { score: number };

function validateVector(vector: number[], label: string): void {
  if (!Array.isArray(vector) || vector.length === 0) {
    throw new Error(`${label} must be a non-empty vector.`);
  }
  if (vector.some((value) => !Number.isFinite(value))) {
    throw new Error(`${label} contains a non-finite value.`);
  }
}

export function cosineSimilarity(left: number[], right: number[]): number {
  validateVector(left, 'Left vector');
  validateVector(right, 'Right vector');
  if (left.length !== right.length) throw new Error('Vector dimensions must match.');

  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let i = 0; i < left.length; i += 1) {
    dot += left[i] * right[i];
    leftNorm += left[i] * left[i];
    rightNorm += right[i] * right[i];
  }
  const denominator = Math.sqrt(leftNorm) * Math.sqrt(rightNorm);
  return denominator === 0 ? 0 : dot / denominator;
}

export function rankDocumentsByEmbedding(
  queryEmbedding: number[],
  documents: EmbeddedDocument[],
  limit = 5,
): RankedDocument[] {
  validateVector(queryEmbedding, 'Query embedding');
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('Result limit must be an integer from 1 to 100.');
  }
  return documents
    .map((document) => ({
      ...document,
      score: cosineSimilarity(queryEmbedding, document.embedding),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
