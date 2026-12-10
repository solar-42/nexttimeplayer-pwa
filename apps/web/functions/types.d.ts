type PagesFunction = (context: {
  request: Request;
  env: unknown;
  next: () => Promise<Response>;
  waitUntil: (promise: Promise<unknown>) => void;
}) => Response | Promise<Response>;
