BEGIN READ ONLY;
WITH summary AS (
  SELECT runs.id AS run_id, runs.thread_id, runs.turn_id, runs.terminal,
         tasks.status, tasks.task_type,
         (SELECT count(*) FROM runtime_agui_events ev
          WHERE ev.run_id = runs.id AND ev.event->>'type' = 'RUN_STARTED') AS started_events,
         (SELECT count(*) FROM runtime_agui_events ev
          WHERE ev.run_id = runs.id AND ev.event->>'type' = 'RUN_FINISHED') AS finished_events,
         (SELECT count(*) FROM runtime_agui_events ev
          WHERE ev.run_id = runs.id AND ev.event->>'type' = 'RUN_ERROR') AS error_events,
         coalesce((SELECT json_agg(json_build_object('id', links.operation_id, 'status', op.status) ORDER BY links.operation_id)
          FROM runtime_operation_runs links JOIN runtime_tasks op ON op.id = links.operation_id
          WHERE links.run_id = runs.id), '[]'::json) AS operations,
         coalesce((SELECT json_agg(receipts.action_phase ORDER BY receipts.action_phase)
          FROM runtime_model_request_receipts receipts WHERE receipts.action_session_id = runs.id), '[]'::json) AS model_phases
  FROM runtime_agui_runs runs
  LEFT JOIN runtime_tasks tasks ON tasks.id = runs.id
)
SELECT coalesce(json_agg(row_to_json(summary) ORDER BY summary.run_id), '[]'::json) FROM summary;
COMMIT;
