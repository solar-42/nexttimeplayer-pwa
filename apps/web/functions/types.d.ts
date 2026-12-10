type PagesFunction = (context: {
  request: Request;
  env: unknown;
  next: () => Promise<Response>;
}) => Response | Promise<Response>;
