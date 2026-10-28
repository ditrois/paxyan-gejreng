import { create } from 'zustand';
import { newProject, projectSchema, type Project } from './project';

interface EditorState {
  project: Project;
  revision: number;
  past: Project[];
  future: Project[];
  gesture: { project: Project; future: Project[]; kind: 'pointer' | 'field' } | null;
  beginGesture: (kind?: 'pointer' | 'field') => void;
  endGesture: () => void;
  cancelGesture: () => void;
  edit: (fn: (p: Project) => void) => void;
  replace: (p: Project) => void;
  undo: () => void;
  redo: () => void;
}
export const useEditor = create<EditorState>((set, get) => ({
  project: newProject(),
  revision: 0,
  past: [],
  future: [],
  gesture: null,
  beginGesture: (kind = 'pointer') => {
    get().endGesture();
    set((s) => ({ gesture: { project: s.project, future: s.future, kind } }));
  },
  endGesture: () =>
    set((s) => {
      if (!s.gesture) return s;
      const changed = JSON.stringify(s.project) !== JSON.stringify(s.gesture.project);
      return {
        gesture: null,
        past: changed ? [...s.past.slice(-39), s.gesture.project] : s.past,
        future: changed ? [] : s.gesture.future,
      };
    }),
  cancelGesture: () =>
    set((s) =>
      s.gesture
        ? {
            project: s.gesture.project,
            future: s.gesture.future,
            gesture: null,
            revision: s.revision + 1,
          }
        : s,
    ),
  edit: (fn) =>
    set((s) => {
      const project = structuredClone(s.project);
      fn(project);
      projectSchema.parse(project);
      if (JSON.stringify(project) === JSON.stringify(s.project)) return s;
      return {
        project,
        past: s.gesture ? s.past : [...s.past.slice(-39), s.project],
        future: [],
        revision: s.revision + 1,
      };
    }),
  replace: (project) =>
    set((s) => ({ project, past: [], future: [], gesture: null, revision: s.revision + 1 })),
  undo: () => {
    get().endGesture();
    set((s) =>
      !s.past.length
        ? s
        : {
            project: s.past.at(-1)!,
            past: s.past.slice(0, -1),
            future: [s.project, ...s.future],
            revision: s.revision + 1,
          },
    );
  },
  redo: () => {
    get().endGesture();
    set((s) =>
      !s.future.length
        ? s
        : {
            project: s.future[0],
            future: s.future.slice(1),
            past: [...s.past, s.project],
            revision: s.revision + 1,
          },
    );
  },
}));
