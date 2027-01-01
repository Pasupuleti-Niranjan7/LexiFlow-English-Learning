// Exposes the shared writer's status (pending and dropped records) to components.

import { useEffect, useState } from 'react';
import { readingWrites, type WriteStatus } from './durableWrites';

export function useWriteStatus(): WriteStatus {
  const [status, setStatus] = useState<WriteStatus>(() => readingWrites.status());
  useEffect(() => readingWrites.subscribe(setStatus), []);
  return status;
}
