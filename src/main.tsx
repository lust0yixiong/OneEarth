import { createRoot } from "react-dom/client";
import { AccountGate } from "./components/AccountGate";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import "./styles/account.css";
import "./workbench/workbench.css";
import "./workbench/research-history.css";

createRoot(document.getElementById("root")!).render(<AppErrorBoundary><AccountGate /></AppErrorBoundary>);
