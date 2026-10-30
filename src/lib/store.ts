import { create } from 'zustand';
import { newProject, projectSchema, type Project } from './project';
import { plainProject } from './plain-project';
import { joinCueTimings } from './timing';
const content = (project: Project) => JSON.stringify({ ...project, revision: 0 });
const stamped = (project: Project, revision: number) => ({ ...project, revision });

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
      const changed = content(s.project) !== content(s.gesture.project);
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
            project: stamped(s.gesture.project, s.revision + 1),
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
      if (project.source) project.cues = joinCueTimings(project.cues, project.source.duration);
      projectSchema.parse(project);
      if (content(project) === content(s.project)) return s;
      project.revision = s.revision + 1;
      return {
        project,
        past: s.gesture ? s.past : [...s.past.slice(-39), s.project],
        future: [],
        revision: s.revision + 1,
      };
    }),
  replace: (incoming) =>
    set((s) => {
      let project = plainProject(incoming);
      if (project.source) {
        const cues = joinCueTimings(project.cues, project.source.duration);
        if (cues !== project.cues)
          project = {
            ...project,
            cues,
            originalProject: project.originalProject ?? JSON.stringify(incoming),
          };
      }
      const revision = Math.max(s.revision + 1, project.revision);
      return { project, past: [], future: [], gesture: null, revision };
    }),
  undo: () => {
    get().endGesture();
    set((s) =>
      !s.past.length
        ? s
        : {
            project: stamped(s.past.at(-1)!, s.revision + 1),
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
            project: stamped(s.future[0], s.revision + 1),
            future: s.future.slice(1),
            past: [...s.past, s.project],
            revision: s.revision + 1,
          },
    );
  },
}));
