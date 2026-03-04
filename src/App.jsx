import { useEffect, useState } from "react";
import mondaySdk from "monday-sdk-js";
import VantageApp from "./components/VantageApp";

const monday = mondaySdk();

export default function App() {
  const [context, setContext] = useState(null);

  useEffect(() => {
    // Initialize the Monday SDK and get context
    monday.listen("context", (res) => {
      setContext(res.data);
    });
  }, []);

  return <VantageApp monday={monday} context={context} />;
}
