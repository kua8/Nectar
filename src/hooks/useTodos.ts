import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface Todo {
  id: string;
  text: string;
  done: boolean;
  due: number | null;
  createdAt: number;
}

export function useTodos(): Todo[] {
  const [todos, setTodos] = useState<Todo[]>([]);
  useEffect(() => {
    let alive = true;
    invoke<Todo[]>("todo_list")
      .then((l) => alive && setTodos(l))
      .catch(() => {});
    const unlisten = listen<Todo[]>("todos-updated", (e) => setTodos(e.payload));
    return () => {
      alive = false;
      unlisten.then((fn) => fn());
    };
  }, []);
  return todos;
}
