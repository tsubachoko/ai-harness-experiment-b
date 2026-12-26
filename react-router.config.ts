import type { Config } from "@react-router/dev/config";

export default {
  ssr: true,
  // 画面が少ないため、経路の一覧は最初にまとめて渡す。既定の遅延取得は、画面を素早く移ると中断されて
  // コンソールエラーになり、切断中は画面遷移そのものを失敗させる
  routeDiscovery: { mode: "initial" },
} satisfies Config;
