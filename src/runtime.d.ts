declare module 'virtual:chordcut-runtime' {
  const runtime: {
    urls: string[];
    digest: string;
    size: number;
    version: string;
    module: { url: string; digest: string; size: number };
  };
  export default runtime;
}
