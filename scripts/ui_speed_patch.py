"""控车加速补丁（v0.0.0.53）。

前端侧：
1. 新增 callControl()：走原生 controlFast 快速确认（服务端受理即返回），最终结果由原生后台轮询后回调
   window.__controlResult(cbId, payload)。
2. runControl / 地图闪灯鸣笛 / 一键启动·熄火 改为快速确认，按钮即时恢复，不再等待车辆执行完成。
3. 空调分段设置（callAirControl）仍走原来的 control 严格等待，保持已实测可用的时序。
"""
import os


def _replace_once(s, old, new, marker, name):
    if marker in s:
        print("speed patch: " + name + " already applied")
        return s
    if s.count(old) != 1:
        raise SystemExit("speed patch failed: " + name + " count=" + str(s.count(old)))
    print("speed patch: " + name)
    return s.replace(old, new, 1)


def apply_ui_speed(web):
    app = os.path.join(web, "app.js")
    with open(app, encoding="utf-8") as f:
        js = f.read()

    helper = '''  /* ---------------- 控车加速：快速确认 + 后台回传最终结果 ---------------- */
  var ctrlWait = {};
  window.__controlResult = function (id, payload) {
    var w = ctrlWait[id];
    delete ctrlWait[id];
    if (!payload) return;
    var label = (w && w.label) || '指令';
    if (payload.state === 'FAILED') {
      S.opt = {};
      toast('✗ ' + label + ' 失败：' + (payload.msg || '请稍后重试'));
    } else if (payload.state === 'IN_PROGRESS') {
      S.opt = {};
      toast(label + '：' + (payload.msg || '指令已下发，车辆长时间无响应'));
    }
    refreshAll(false, true);
  };
  function callControl(op, type, ext, label) {
    return new Promise(function (resolve) {
      var id = 'cb' + (++seq);
      pending[id] = resolve;
      ctrlWait[id] = { label: label || '指令', type: type, op: op };
      try { N.controlFast(op, type, ext || '{}', id); }
      catch (e) { delete pending[id]; delete ctrlWait[id]; resolve({ ok: false, msg: '调用失败：' + e }); }
    });
  }

'''
    js = _replace_once(js,
        "  /* ---------------- 全局状态 ---------------- */",
        helper + "  /* ---------------- 全局状态 ---------------- */",
        "function callControl(op, type, ext, label)", "controlFast helper")

    js = _replace_once(js,
        "    var res = await call('control', op, type, '{}');",
        "    var res = await callControl(op, type, '{}', label);",
        "var res = await callControl(op, type, '{}', label);", "runControl fast ack")
    js = _replace_once(js,
        "    var res = await call('control', 'OPEN', 'FIND_VEHICLE', '{}');",
        "    var res = await callControl('OPEN', 'FIND_VEHICLE', '{}', '闪灯鸣笛');",
        "callControl('OPEN', 'FIND_VEHICLE', '{}', '闪灯鸣笛')", "map horn fast ack")
    js = _replace_once(js,
        "        var r1 = await call('control', 'OPEN', 'ENGINE', '{}');",
        "        var r1 = await callControl('OPEN', 'ENGINE', '{}', '启动车辆');",
        "callControl('OPEN', 'ENGINE', '{}', '启动车辆')", "one-key engine start fast ack")
    js = _replace_once(js,
        "        var r2 = await call('control', 'CLOSE', 'ENGINE', '{}');",
        "        var r2 = await callControl('CLOSE', 'ENGINE', '{}', '远程熄火');",
        "callControl('CLOSE', 'ENGINE', '{}', '远程熄火')", "one-key stop engine fast ack")
    js = _replace_once(js,
        "      var r = await call('control', 'CLOSE', 'ENGINE', '{}');",
        "      var r = await callControl('CLOSE', 'ENGINE', '{}', '远程熄火');",
        "var r = await callControl('CLOSE', 'ENGINE', '{}', '远程熄火');", "one-key engine off fast ack")

    with open(app, "w", encoding="utf-8") as f:
        f.write(js)
    print("speed patch: done")
