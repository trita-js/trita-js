import { renderHtmlResponse, runInRequestScope } from "trita-js/server/fetch";
import Button from "./Button.tsx";

export default {
  fetch: (request: Request) => runInRequestScope(request, () => renderHtmlResponse(request, <Button />)),
};
