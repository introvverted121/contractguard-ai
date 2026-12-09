import { BrowserRouter, Route, Routes } from "react-router-dom";
import { EvalPage } from "./pages/EvalPage";
import { WorkspacePage } from "./pages/WorkspacePage";

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<WorkspacePage />} />
        <Route path="/eval" element={<EvalPage />} />
        <Route path="*" element={<WorkspacePage />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
