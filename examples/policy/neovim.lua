-- From the repository root, load with nvim -u examples/policy/neovim.lua
local server = vim.fn.fnamemodify(debug.getinfo(1, 'S').source:sub(2), ':p:h') .. '/../../tools/promptkit-lsp.mjs'
vim.diagnostic.config({ virtual_text = true })
vim.api.nvim_create_autocmd({ 'BufReadPost', 'BufNewFile' }, {
  pattern = { '*.pcontract', '*.reply.json' },
  callback = function(args)
    vim.lsp.start({
      name = 'promptkit',
      cmd = { 'node', server, '--stdio' },
      root_dir = vim.fs.dirname(vim.api.nvim_buf_get_name(args.buf)),
    }, { bufnr = args.buf })
  end,
})
