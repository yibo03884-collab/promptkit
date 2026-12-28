-- Exercise Neovim's actual LSP transport with unsaved buffers only.
local function check()
  local function find(suffix)
    for _, buf in ipairs(vim.api.nvim_list_bufs()) do
      if vim.endswith(vim.api.nvim_buf_get_name(buf), suffix) then return buf end
    end
    error("missing buffer " .. suffix)
  end
  local rule = find("refund.pcontract")
  local reply = find("refund.reply.json")
  local function wait(message, f)
    assert(vim.wait(6000, f, 25), message .. " " .. vim.inspect(vim.diagnostic.get()))
  end
  local function has(buf, code)
    return function()
      for _, d in ipairs(vim.diagnostic.get(buf)) do
        if d.source == "promptkit" and d.code == code then return true end
      end
      return false
    end
  end
  local function clear(buf)
    return function() return #vim.diagnostic.get(buf) == 0 end
  end
  wait("missing receipt", has(reply, "C018"))
  local client = assert(vim.lsp.get_clients({name="promptkit",bufnr=rule})[1])
  assert(client.attached_buffers[reply], "missing sibling")
  local function replace(buf, text)
    vim.api.nvim_buf_set_lines(buf, 0, -1, false, vim.split(text, "\n", {plain=true}))
  end
  local before = table.concat(vim.api.nvim_buf_get_lines(rule, 0, -1, false), "\n")
  replace(reply, '{"order":"A02","action":"refund","paid":true,"amount":8,"reason":"尺码不合","review":{"code":"R1"}}')
  wait("stale C018", clear(reply))
  replace(reply, '{"order":"A03","action":"cancel","paid":false,"amount":0,"reason":"无效"}')
  wait("forbidden field", has(reply, "C019"))
  replace(rule, before.."\nwhen all typo=true require reason")
  wait("typo in rule", has(rule, "P020"))
  wait("stale reply after typo", clear(reply))
  replace(rule, before)
  wait("valid rule", clear(rule))
  wait("missing recheck", has(reply, "C019"))
  vim.api.nvim_buf_delete(rule, {force=true})
  wait("stale after closing sibling", clear(reply))
  print("promptkit Neovim OK: C018, edit, C019, P020, restore, close")
end

local ok, err = pcall(check)
if not ok then
  vim.api.nvim_err_writeln(tostring(err))
  vim.cmd("cquit! 1")
else
  vim.cmd("qa!")
end
