import { BrowserRouter, Route, Routes } from "react-router-dom";
import { ByokDrawer } from "./components/ByokDrawer";
import { ComparePage } from "./pages/ComparePage";
import { EvalPage } from "./pages/EvalPage";
import { WorkspacePage } from "./pages/WorkspacePage";
import { ByokProvider, useByok } from "./state/ByokContext";

function GlobalByokDrawer() {
  const { byokOpen, byokConfig, persistent, saveByok, clearByok, closeByok } = useByok();
  return (
    <ByokDrawer
      open={byokOpen}
      initialConfig={byokConfig}
      persistent={persistent}
      onSave={saveByok}
      onClear={clearByok}
      onClose={closeByok}
    />
  );
}

export function App() {
  return (
    <ByokProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<WorkspacePage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="/eval" element={<EvalPage />} />
          <Route path="*" element={<WorkspacePage />} />
        </Routes>
        <GlobalByokDrawer />
      </BrowserRouter>
    </ByokProvider>
  );
}

export default App;