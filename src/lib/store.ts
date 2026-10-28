import { create } from 'zustand';
import { newProject, projectSchema, type Project } from './project';

interface EditorState {
  project: Project;
  revision: number;
  past: Project[];
  future: Project[];
  edit: (fn: (p: Project) => void) => void;
  replace: (p: Project) => void;
  undo: () => void;
  redo: () => void;
}
export const useEditor = create<EditorState>((set) => ({
  project: newProject(),
  revision: 0,
  past: [],
  future: [],
  edit: (fn) =>
    set((s) => {
      const project = structuredClone(s.project);
      fn(project);
      projectSchema.parse(project);
      return {
        project,
        past: [...s.past.slice(-39), s.project],
        future: [],
        revision: s.revision + 1,
      };
    }),
  replace: (project) => set((s) => ({ project, past: [], future: [], revision: s.revision + 1 })),
  undo: () =>
    set((s) =>
      !s.past.length
        ? s
        : {
            project: s.past.at(-1)!,
            past: s.past.slice(0, -1),
            future: [s.project, ...s.future],
            revision: s.revision + 1,
          },
    ),
  redo: () =>
    set((s) =>
      !s.future.length
        ? s
        : {
            project: s.future[0],
            future: s.future.slice(1),
            past: [...s.past, s.project],
            revision: s.revision + 1,
          },
    ),
}));
