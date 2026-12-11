import { useEffect, useState } from "react";

type Result<T> = { data: T | null; error: string | null };

/** Loads something when the component appears and again whenever `key` changes. */
export function useRequest<T>(key: string, load: () => Promise<T>): Result<T> {
  const [state, setState] = useState<Result<T> & { key: string }>({
    key,
    data: null,
    error: null,
  });

  useEffect(() => {
    let current = true;
    load().then(
      (data) => current && setState({ key, data, error: null }),
      (error: unknown) =>
        current &&
        setState({
          key,
          data: null,
          error: error instanceof Error ? error.message : String(error),
        }),
    );
    return () => {
      current = false;
    };
    // `load` is a new function on every render; `key` says when its answer would differ.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Until the new answer arrives, the previous one belongs to another key.
  return state.key === key ? state : { data: null, error: null };
}
