import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { CollageDoc, MediaMap } from '../types';
import { createDoc, usedUrls, withPoses } from './collageDoc';
import { queuePreview, revokeLater } from './previewImage';

const MAX_HISTORY = 40;
/** Changes with the same key inside this window (slider drags, panning) become one undo step. */
const MERGE_MS = 800;

interface History {
  past: CollageDoc[];
  present: CollageDoc;
  future: CollageDoc[];
  key?: string;
  at: number;
}

type Action =
  | { type: 'change'; recipe: (doc: CollageDoc) => CollageDoc; key?: string; at: number }
  | { type: 'undo' }
  | { type: 'redo' };

export const historyReducer = (state: History, action: Action): History => {
  if (action.type === 'undo') {
    if (!state.past.length) return state;
    return {
      past: state.past.slice(0, -1),
      present: state.past[state.past.length - 1],
      future: [state.present, ...state.future],
      at: 0,
    };
  }
  if (action.type === 'redo') {
    if (!state.future.length) return state;
    return { past: [...state.past, state.present], present: state.future[0], future: state.future.slice(1), at: 0 };
  }
  let present = action.recipe(state.present);
  if (present === state.present) return state;
  if (present.mode === 'free') present = withPoses(present);
  const merge = action.key !== undefined && action.key === state.key && action.at - state.at < MERGE_MS;
  return {
    past: merge ? state.past : [...state.past, state.present].slice(-MAX_HISTORY),
    present,
    future: [],
    key: action.key,
    at: action.at,
  };
};

export const createHistory = (): History => ({ past: [], present: createDoc(), future: [], at: 0 });

export const useCollage = () => {
  const [history, dispatch] = useReducer(historyReducer, undefined, createHistory);
  const [media, setMedia] = useState<MediaMap>({});
  const mediaRef = useRef(media);
  mediaRef.current = media;
  /** Every object URL made here; released once neither the collage nor its undo history needs it. */
  const owned = useRef(new Set<string>());

  const change = useCallback((recipe: (doc: CollageDoc) => CollageDoc, key?: string) => {
    dispatch({ type: 'change', recipe, key, at: Date.now() });
  }, []);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);

  /** Register files: returns their urls at once and prepares light previews in the background. */
  const register = useCallback((files: File[]): string[] => {
    const urls = files.map((file) => URL.createObjectURL(file));
    setMedia((prev) => ({ ...prev, ...Object.fromEntries(urls.map((url) => [url, { loading: true }])) }));
    urls.forEach((url, i) => {
      owned.current.add(url);
      void queuePreview(files[i]).then(({ url: previewUrl, ratio }) => {
        if (!owned.current.has(url)) {
          revokeLater(previewUrl ?? undefined);
          return;
        }
        setMedia((prev) => ({ ...prev, [url]: { ratio, ...(previewUrl ? { previewUrl } : {}) } }));
      });
    });
    return urls;
  }, []);

  /** Fallback for files whose proportions were not known yet (preview decoder unavailable). */
  const reportRatio = useCallback((url: string, ratio: number) => {
    setMedia((prev) => (prev[url]?.ratio || !ratio ? prev : { ...prev, [url]: { ...prev[url], ratio } }));
  }, []);

  useEffect(() => {
    const used = new Set([...history.past, history.present, ...history.future].flatMap(usedUrls));
    const unused = [...owned.current].filter((url) => !used.has(url));
    if (!unused.length) return;
    unused.forEach((url) => {
      owned.current.delete(url);
      revokeLater(url, mediaRef.current[url]?.previewUrl);
    });
    setMedia((prev) => Object.fromEntries(Object.entries(prev).filter(([url]) => !unused.includes(url))));
  }, [history]);

  return {
    doc: history.present,
    media,
    change,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    register,
    reportRatio,
  };
};
