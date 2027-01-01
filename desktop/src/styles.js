// Injected into the host document by main.jsx and removed via ctx.onDispose.
// Every color comes from Hermes theme variables; no literal color values here.
export const CSS = `
.ck-root{
  --ck-bg:var(--ui-bg-editor,var(--ui-bg-chrome,var(--ui-bg-secondary)));
  --ck-panel:var(--ui-bg-secondary,var(--ui-bg-tertiary));
  --ck-panel-2:var(--ui-bg-tertiary,var(--ui-bg-secondary));
  --ck-border:var(--ui-stroke-secondary,var(--dt-border,var(--ui-border)));
  --ck-border-strong:var(--ui-stroke-primary,var(--ck-border));
  --ck-text:var(--ui-text-primary);
  --ck-text-2:var(--ui-text-secondary);
  --ck-text-3:var(--ui-text-tertiary);
  --ck-accent:var(--ui-accent,var(--ui-text-primary));
  --ck-danger:var(--ui-red,var(--dt-destructive,var(--ui-text-primary)));
  --ck-success:var(--ui-green,var(--ui-accent));
  --ck-warning:var(--ui-status-warning,var(--ui-orange,var(--ui-accent)));
  --ck-hover:var(--ui-control-hover-background,var(--ui-bg-tertiary));
  --ck-mono:var(--font-mono,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace);
  display:flex;flex-direction:column;gap:12px;box-sizing:border-box;
  width:100%;height:100%;min-height:0;flex:1 1 auto;overflow:auto;
  padding:14px;color:var(--ck-text);background:var(--ck-bg);
  font-family:var(--ui-font-sans,system-ui,-apple-system,"Segoe UI",sans-serif);
  font-size:13px;line-height:1.45;
}
.ck-root *,.ck-modal-backdrop *{box-sizing:border-box}
.ck-root.ck-settings-page{height:auto;min-height:0;overflow:visible;padding:0;background:none}
.ck-root :focus-visible,.ck-modal-backdrop :focus-visible{outline:2px solid var(--ck-accent);outline-offset:2px}
.ck-root ::selection{background:var(--ck-accent) !important;color:var(--ck-bg) !important}
.ck-root ::highlight(ck-selection){background:var(--ck-accent);color:var(--ck-bg)}
.ck-header{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap}
.ck-title-wrap{display:flex;flex-direction:column;gap:7px;min-width:0}
.ck-title-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ck-title{margin:0;font-size:19px;line-height:1.2;font-weight:650;letter-spacing:-0.01em}
.ck-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.ck-view-tabs,.ck-tabs{display:inline-flex;align-items:center;gap:2px;padding:2px;border:1px solid var(--ck-border);
  border-radius:7px;background:var(--ck-panel);align-self:flex-start}
.ck-tab{border:0;border-radius:5px;background:none;color:var(--ck-text-2);padding:4px 10px;font:inherit;
  font-size:12px;font-weight:500;cursor:pointer}
.ck-tab:hover{background:var(--ck-hover);color:var(--ck-text)}
.ck-tab[data-active="true"]{background:var(--ck-panel-2);color:var(--ck-text);border:1px solid var(--ck-border)}
.ck-chip{display:inline-flex;align-items:center;gap:4px;max-width:100%;
  border:1px solid var(--ck-border);background:var(--ck-panel);color:var(--ck-text-2);
  border-radius:999px;padding:2px 8px;font-size:11px;line-height:1.5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ck-chip[data-tone="ok"]{color:var(--ck-success);border-color:var(--ck-success)}
.ck-chip[data-tone="warn"]{color:var(--ck-warning);border-color:var(--ck-warning)}
.ck-chip[data-tone="error"]{color:var(--ck-danger);border-color:var(--ck-danger)}
.ck-chip[data-tone="accent"]{color:var(--ck-accent);border-color:var(--ck-accent)}
.ck-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;
  min-height:29px;padding:5px 10px;border-radius:6px;border:1px solid var(--ck-border);
  background:var(--ck-panel-2);color:var(--ck-text);font:inherit;font-size:12px;font-weight:500;
  cursor:pointer;white-space:nowrap}
.ck-btn:hover:not(:disabled){background:var(--ck-hover)}
.ck-btn:disabled{opacity:.48;cursor:not-allowed}
.ck-btn[data-variant="primary"]{background:var(--ui-bg-primary,var(--ck-accent));border-color:var(--ck-accent);color:var(--ui-text-primary)}
.ck-btn[data-variant="danger"]{color:var(--ck-danger);border-color:var(--ck-danger)}
.ck-btn[data-variant="ghost"]{background:none;border-color:var(--ck-border);color:var(--ck-text-2)}
.ck-btn[data-size="small"]{min-height:24px;padding:2px 7px;font-size:11px}
.ck-icon-btn{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;
  border:1px solid var(--ck-border);border-radius:5px;background:var(--ck-panel-2);color:var(--ck-text);cursor:pointer;font:inherit}
.ck-icon-btn:hover:not(:disabled){background:var(--ck-hover)}
.ck-icon-btn:disabled{opacity:.4;cursor:not-allowed}
.ck-add-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:8px;border:1px solid var(--ck-border);
  border-radius:9px;background:var(--ck-panel)}
.ck-section{display:flex;flex-direction:column;gap:10px;min-width:0;
  border:1px solid var(--ck-border);background:var(--ck-panel);border-radius:10px;padding:12px}
.ck-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.ck-section-title{margin:0;font-size:14px;line-height:1.25;font-weight:600}
.ck-subhead{margin:0;font-size:12px;font-weight:600;color:var(--ck-text-2)}
.ck-muted{color:var(--ck-text-3);font-size:12px;margin:0}
.ck-note{margin:0;font-size:12px;color:var(--ck-warning)}
.ck-small{font-size:11px}
.ck-mono{font-family:var(--ck-mono);font-size:11px;overflow-wrap:anywhere}
.ck-alert{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-radius:8px;
  border:1px solid var(--ck-border);background:var(--ck-panel-2);color:var(--ck-text);font-size:12px}
.ck-alert[data-kind="error"]{border-color:var(--ck-danger);color:var(--ck-danger)}
.ck-alert[data-kind="warn"]{border-color:var(--ck-warning);color:var(--ck-warning)}
.ck-alert[data-kind="ok"]{border-color:var(--ck-success);color:var(--ck-success)}
.ck-alert p{margin:0}
.ck-modal-backdrop.ck-clear-dialog-backdrop{background:transparent}
.ck-clear-dialog-backdrop::before{content:"";position:absolute;inset:0;background:var(--ui-bg-chrome,var(--ui-bg-editor));opacity:.45}
.ck-clear-dialog-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap}
.ck-status-line{font-size:12px;color:var(--ck-text-2)}
.ck-view-panel{display:flex;flex-direction:column;gap:12px;min-width:0}
.ck-workbench-grid{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(300px,.9fr);gap:12px;align-items:start}
.ck-stack{display:flex;flex-direction:column;gap:9px;min-width:0}
.ck-subcard{display:flex;flex-direction:column;gap:8px;border:1px solid var(--ck-border);
  background:var(--ck-panel-2);border-radius:8px;padding:9px}
.ck-row{display:flex;align-items:center;gap:7px;min-width:0}
.ck-row-wrap{flex-wrap:wrap}
.ck-row-between{justify-content:space-between}
.ck-spacer{flex:1 1 auto;min-width:0}
.ck-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.ck-field-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.ck-copy-control{display:inline-flex;align-items:center;gap:6px}
.ck-copy-status{font-size:11px;color:var(--ck-success)}
.ck-field > label,.ck-label{font-size:11px;font-weight:600;color:var(--ck-text-2)}
.ck-field-hint{font-size:11px;color:var(--ck-text-3)}
.ck-field-hint[data-tone="error"]{color:var(--ck-danger)}
.ck-input{width:100%;min-width:0;min-height:30px;padding:5px 8px;border-radius:6px;
  border:1px solid var(--ck-border);background:var(--ck-panel-2);color:var(--ck-text);
  font:inherit;font-size:12px}
.ck-input::placeholder{color:var(--ck-text-3)}
.ck-input:disabled{opacity:.55}
select.ck-input{appearance:auto}
textarea.ck-input{resize:vertical}
.ck-textarea{min-height:64px;line-height:1.45}
.ck-textarea-code{min-height:190px;font-family:var(--ck-mono);font-size:12px;line-height:1.5;white-space:pre-wrap}
.ck-check-row{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ck-text);cursor:pointer}
.ck-check-row input{accent-color:var(--ck-accent)}
.ck-target-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.ck-folder-list,.ck-file-list,.ck-task-list,.ck-run-items,.ck-run-groups,.ck-run-history{
  display:flex;flex-direction:column;gap:6px;min-width:0}
.ck-file-list{max-height:170px;overflow:auto;padding:6px;border:1px solid var(--ck-border);
  border-radius:7px;background:var(--ck-panel-2)}
.ck-folder-row,.ck-history-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;
  border:1px solid var(--ck-border);border-radius:7px;padding:6px 8px;background:var(--ck-panel-2)}
button.ck-history-row{width:100%;font:inherit;color:var(--ck-text);text-align:left;cursor:pointer}
button.ck-history-row:hover{border-color:var(--ck-border-strong);background:var(--ck-panel)}
.ck-folder-row[data-active="true"],.ck-history-row[data-active="true"]{border-color:var(--ck-accent)}
.ck-folder-info{display:flex;flex-direction:column;gap:1px;min-width:0}
.ck-task-section{gap:9px}
.ck-task-row{display:grid;grid-template-columns:auto auto minmax(0,1fr) minmax(120px,auto) auto;gap:7px;align-items:start;
  border:1px solid var(--ck-border);border-radius:8px;background:var(--ck-panel-2);padding:8px 9px;min-width:0}
.ck-task-row[data-selected="true"]{border-color:var(--ck-accent)}
.ck-task-row[data-status="failed"]{border-left:3px solid var(--ck-danger)}
.ck-task-row[data-status="running"]{border-left:3px solid var(--ck-accent)}
.ck-task-row[data-status="done"]{border-left:3px solid var(--ck-success)}
.ck-task-select,.ck-drag-handle{display:flex;align-items:center;padding-top:1px}
.ck-drag-handle{color:var(--ck-text-3);cursor:grab;user-select:none}
.ck-task-main{display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:0;border:0;background:none;
  color:var(--ck-text);padding:0;text-align:left;font:inherit;cursor:pointer}
.ck-task-title{font-weight:600;font-size:12px;overflow-wrap:anywhere}
.ck-task-meta{display:flex;gap:4px 9px;flex-wrap:wrap;font-size:11px;color:var(--ck-text-2)}
.ck-task-detail{font-size:11px;color:var(--ck-text-3);overflow-wrap:anywhere}
.ck-task-status{display:flex;flex-direction:column;align-items:flex-end;gap:3px;text-align:right;min-width:0}
.ck-task-actions{display:flex;align-items:center;justify-content:flex-end;gap:4px;flex-wrap:wrap;max-width:170px}
.ck-bulk-bar{display:flex;align-items:center;gap:7px;flex-wrap:wrap;border-top:1px solid var(--ck-border);padding-top:8px;
  font-size:12px;color:var(--ck-text-2)}
.ck-inspector{position:sticky;top:0}
.ck-source-list{display:flex;flex-direction:column;gap:4px;font-size:11px;color:var(--ck-text-2)}
.ck-source-row{display:flex;align-items:center;justify-content:space-between;gap:6px;border:1px solid var(--ck-border);
  border-radius:5px;padding:2px 4px 2px 7px;background:var(--ck-panel-2)}
.ck-source-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.ck-x{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;padding:0;
  border:0;border-radius:4px;background:none;color:var(--ck-text-3);cursor:pointer;font:inherit;line-height:1}
.ck-x:hover:not(:disabled){background:var(--ck-hover);color:var(--ck-text)}
.ck-x:disabled{opacity:.4;cursor:not-allowed}
.ck-badge{display:inline-flex;align-items:center;border:1px solid var(--ck-border);border-radius:5px;
  padding:1px 6px;font-size:10px;line-height:1.5;color:var(--ck-text-2);white-space:nowrap}
.ck-badge[data-status="ok"],.ck-badge[data-status="done"],.ck-badge[data-status="completed"]{color:var(--ck-success);border-color:var(--ck-success)}
.ck-badge[data-status="error"],.ck-badge[data-status="failed"]{color:var(--ck-danger);border-color:var(--ck-danger)}
.ck-badge[data-status="running"],.ck-badge[data-status="queued"],.ck-badge[data-status="waiting"]{color:var(--ck-accent);border-color:var(--ck-accent)}
.ck-badge[data-status="skipped"],.ck-badge[data-status="cancelled"],.ck-badge[data-status="interrupted"],.ck-badge[data-status="not_started"]{color:var(--ck-text-3)}
.ck-progress{width:100%;height:6px;accent-color:var(--ck-accent)}
.ck-message{font-size:11px;color:var(--ck-text-2);overflow-wrap:anywhere}
.ck-message[data-tone="error"]{color:var(--ck-danger)}
.ck-outputs{display:flex;flex-direction:column;gap:3px}
.ck-output-row{display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap}
.ck-output-path{font-family:var(--ck-mono);font-size:11px;color:var(--ck-text-2);overflow-wrap:anywhere;min-width:0}
.ck-details{border-top:1px solid var(--ck-border);padding-top:5px}
.ck-details summary{cursor:pointer;font-size:11px;color:var(--ck-text-2)}
.ck-details ol,.ck-details ul{margin:5px 0 0 18px;padding:0;font-size:11px;color:var(--ck-text)}
.ck-details li{margin:2px 0}
.ck-log{height:280px;overflow:auto;border:1px solid var(--ck-border);border-radius:7px;
  background:var(--ck-panel-2);padding:7px 8px;font-family:var(--ck-mono);font-size:11px;line-height:1.55}
.ck-log-filter{flex:1 1 180px;min-height:26px;padding:2px 7px;font-size:11px}
.ck-log-line{display:flex;gap:6px;white-space:pre-wrap;overflow-wrap:anywhere}
.ck-log-time{color:var(--ck-text-3);flex:0 0 auto}
.ck-log-status{flex:0 0 auto;color:var(--ck-text-2)}
.ck-log-line[data-status="OK"] .ck-log-status{color:var(--ck-success)}
.ck-log-line[data-status="ERROR"] .ck-log-status,.ck-log-line[data-status="FATAL"] .ck-log-status{color:var(--ck-danger)}
.ck-log-line[data-status="SKIPPED"] .ck-log-status,.ck-log-line[data-status="CANCELLED"] .ck-log-status{color:var(--ck-text-3)}
.ck-log-text{color:var(--ck-text);min-width:0}
.ck-text-tools .ck-textarea-code{min-height:300px}
.ck-textarea-wrap{position:relative;display:flex;min-width:0}
.ck-input-wrap{position:relative;display:block;width:100%;min-width:0}
.ck-input-wrap > input,.ck-textarea-wrap > textarea{width:100%}
.ck-input-wrap > input{display:block}
.ck-input-wrap > .ck-selection-mirror,.ck-textarea-wrap > .ck-selection-mirror{position:absolute;margin:0;border:0;min-height:0;overflow:hidden;resize:none;background:transparent;color:transparent;overflow-wrap:break-word;word-break:normal;tab-size:4;pointer-events:none;user-select:none;box-sizing:border-box}
.ck-input-wrap > .ck-selection-mirror{white-space:pre}
.ck-textarea-wrap > .ck-selection-mirror{padding:5px 8px;white-space:pre-wrap}
.ck-log-filter-wrap{display:block;flex:1 1 180px;width:auto;min-width:0}
.ck-selection-mirror-mark{background:var(--ck-accent);color:var(--ck-bg);border-radius:2px;padding:1px 0}
.ck-stack-grow{flex:1 1 auto;min-width:0}
.ck-hidden{display:none !important}
.ck-modal-backdrop{position:fixed;inset:0;top:var(--titlebar-band-height,0px);z-index:var(--z-modal,130);
  display:flex;align-items:flex-start;justify-content:center;padding:24px 14px;overflow:auto;
  background:var(--ui-bg-chrome,var(--ui-bg-editor))}
:root[data-shell='portal'] .ck-modal-backdrop{top:calc(var(--portal-workspace-inset-top,0px) + 1px + var(--portal-chat-bar-height,0px))}
.ck-modal{width:min(760px,100%);display:flex;flex-direction:column;gap:10px;border:1px solid var(--ck-border-strong);
  background:var(--ui-bg-elevated,var(--ck-panel));color:var(--ck-text);border-radius:12px;padding:14px;
  box-shadow:0 12px 40px var(--ck-border-strong)}
.ck-modal.ck-clear-dialog{position:relative;z-index:1;width:min(420px,100%)}
.ck-modal-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.ck-modal-head h2{margin:0;font-size:16px}
.ck-settings-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}
.ck-settings-wide{grid-column:1/-1}
.ck-provider-card{border:1px solid var(--ck-border);border-radius:8px;padding:9px;display:flex;flex-direction:column;gap:7px;background:var(--ck-panel)}
.ck-provider-card legend{padding:0 4px;font-size:12px;font-weight:600;color:var(--ck-text-2)}
.ck-kv{display:flex;gap:6px;flex-wrap:wrap;font-size:11px;color:var(--ck-text-3)}
.ck-empty{border:1px dashed var(--ck-border);border-radius:7px;padding:10px;text-align:center;color:var(--ck-text-3);font-size:12px}
.ck-empty-state{display:flex;flex-direction:column;align-items:center;gap:8px;padding:20px 14px}
.ck-empty-hints{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:2px;font-size:11px;color:var(--ck-text-3)}
.ck-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.ck-run-strip{display:flex;flex-direction:column;gap:6px;border:1px solid var(--ck-accent);border-radius:8px;
  background:var(--ck-panel);padding:8px 10px;font-size:12px}
.ck-run-header{display:flex;flex-direction:column;gap:6px;border:1px solid var(--ck-border);border-radius:8px;
  background:var(--ck-panel-2);padding:9px}
.ck-run-history{flex:0 0 auto;max-height:240px;overflow:auto;padding-right:2px}
.ck-run-group{border:1px solid var(--ck-border);border-radius:8px;background:var(--ck-panel-2);padding:7px 9px}
.ck-run-group-head{display:flex;flex-direction:column;gap:2px;cursor:pointer}
.ck-run-group-title{font-size:12px;font-weight:600;overflow-wrap:anywhere}
.ck-run-group .ck-run-items{margin-top:7px}
.ck-run-item{border:1px solid var(--ck-border);border-radius:7px;background:var(--ck-panel);padding:7px 8px;display:flex;flex-direction:column;gap:5px;min-width:0}
.ck-run-item-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;min-width:0}
.ck-run-item-title{font-weight:600;font-size:12px;overflow-wrap:anywhere}
.ck-run-meta{display:flex;gap:6px 10px;flex-wrap:wrap;font-size:11px;color:var(--ck-text-2)}
.ck-activity-body{display:flex;flex-direction:column;gap:10px;overflow:auto;min-height:0;padding-right:2px}
.ck-root[data-narrow="true"] .ck-workbench-grid,
.ck-root[data-narrow="true"] .ck-settings-grid{grid-template-columns:1fr}
.ck-root[data-narrow="true"] .ck-task-row{grid-template-columns:auto auto minmax(0,1fr);gap:5px}
.ck-root[data-narrow="true"] .ck-task-status{grid-column:3;align-items:flex-start;text-align:left}
.ck-root[data-narrow="true"] .ck-task-actions{grid-column:1/-1;max-width:none;justify-content:flex-start}
.ck-root[data-narrow="true"] .ck-inspector{position:static}
@media (max-width:900px){
  .ck-workbench-grid,.ck-settings-grid{grid-template-columns:1fr}
  .ck-header{align-items:stretch}
  .ck-toolbar{width:100%}
  .ck-inspector{position:static}
  .ck-log{height:220px}
}
`
