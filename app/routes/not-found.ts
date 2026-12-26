import { data } from "react-router";

export const loader = () => {
  throw data("ページが見つかりません", { status: 404 });
};

export default () => null;
