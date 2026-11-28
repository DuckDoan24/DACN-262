import { createBrowserRouter, Navigate } from "react-router";

import AdminShell from "@/components/admin/AdminShell";
import AiConfig from "@/routes/_app.ai-config";
import LogsRoute from "@/routes/_app.logs";
import Monitoring from "@/routes/_app.monitoring";
import UsersRoute from "@/routes/_app.users";
import LoginRoute from "@/routes/login";

export const router = createBrowserRouter([
  { path: "/login", element: <LoginRoute /> },
  {
    path: "/",
    element: <AdminShell />,
    children: [
      { index: true, element: <Navigate to="/users" replace /> },
      { path: "users", element: <UsersRoute /> },
      { path: "logs", element: <LogsRoute /> },
      { path: "monitoring", element: <Monitoring /> },
      { path: "ai-config", element: <AiConfig /> },
    ],
  },
  { path: "*", element: <Navigate to="/users" replace /> },
]);
