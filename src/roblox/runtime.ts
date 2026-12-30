// The Luau that every exported script carries: it builds the objects in DATA, or updates the ones a former run made,
// and measures the result. Runs in Studio only (command bar, or an AI through Studio's tools). Rules it keeps:
//   - what the user added or changed in Studio stays: objects without our mark are never touched, and a property they
//     changed (a name and a place in the tree too) is only written over when the design changed it as well:
//     SuperpencilLast has a hash of what we set, SuperpencilMade the values themselves on objects from a file;
//   - one undo step; `dry` changes nothing and says what it would do; `check` only compares.
// Tested in Studio, in memory. No backticks and no "${" in here.

/** What an exported property is called, how its value is written (one letter) and which part of an update it belongs to
 *  (L layout, K look, T text). ONLY ADD AT THE END: objects in people's places refer to these by number. */
export const PROPS = [
  'Position:dL', 'Size:dL', 'AnchorPoint:vL', 'AutomaticSize:pL', 'Rotation:pL', 'LayoutOrder:pL', 'ZIndex:pL', 'ClipsDescendants:pL',
  'FillDirection:pL', 'SortOrder:pL', 'Padding:uL', 'HorizontalAlignment:pL', 'VerticalAlignment:pL', 'HorizontalFlex:pL', 'VerticalFlex:pL',
  'PaddingTop:uL', 'PaddingRight:uL', 'PaddingBottom:uL', 'PaddingLeft:uL', 'FlexMode:pL', 'Scale:pL', 'AspectRatio:pL',
  'CanvasSize:dL', 'AutomaticCanvasSize:pL', 'ScrollingDirection:pL', 'ScrollBarThickness:pL',
  'BackgroundColor3:cK', 'BackgroundTransparency:pK', 'BorderSizePixel:pK', 'GroupTransparency:pK',
  'Image:pK', 'ImageColor3:cK', 'ImageTransparency:pK', 'ScaleType:pK', 'SliceCenter:rK', 'SliceScale:pK',
  'CornerRadius:uK', 'TopLeftRadius:uK', 'TopRightRadius:uK', 'BottomRightRadius:uK', 'BottomLeftRadius:uK',
  'Color:cK', 'Color:CK', 'Transparency:pK', 'Transparency:NK', 'Type:pK', 'Offset:vK', 'Offset:dK', 'Rotation:pK', 'Scale:pK',
  'Thickness:pK', 'ApplyStrokeMode:pK', 'BorderStrokePosition:pK', 'StrokeSizingMode:pK', 'LineJoinMode:pK',
  'BlurRadius:uK', 'Spread:dK', 'Inset:pK', 'ShowBehindParent:pK', 'Mode:pK', 'ZIndex:pK',
  'Text:pT', 'RichText:pT', 'FontFace:fT', 'TextSize:pT', 'TextColor3:cT', 'TextTransparency:pT', 'TextXAlignment:pT', 'TextYAlignment:pT',
  'TextWrapped:pT', 'LineHeight:pT', 'TextScaled:pT', 'MinTextSize:pT', 'MaxTextSize:pT', 'PlaceholderText:pT', 'PlaceholderColor3:cT', 'ClearTextOnFocus:pT',
  'Source:pL', 'TileSize:dK',
] as const;

export const RUNTIME = String.raw`
local MARK, LAST, KEEP, MADE, DESIGN = "Superpencil", "SuperpencilLast", "SuperpencilKeep", "SuperpencilMade", "SuperpencilDesign"

local function build(o)
	o = o or {}
	local D = game:GetService("HttpService"):JSONDecode(DATA)
	local History = game:GetService("ChangeHistoryService")
	local dry = o.dry or o.check
	local new, changed, removed, kept, problems, waiting, found = {}, {}, {}, {}, {}, {}, {}
	local count = 0

	local props = {}
	for i, s in D.props do
		local name, kind, part = string.match(s, "^(%w+):(%a)(%a)$")
		props[i] = { name = name, kind = kind, part = part }
	end
	local parts = { layout = "L", look = "K", text = "T" }
	local only = o.update and parts[o.update]

	-- ---------- values ----------
	local function value(kind, v)
		if kind == "d" then return UDim2.new(v[1], v[2], v[3], v[4]) end
		if kind == "u" then return UDim.new(v[1], v[2]) end
		if kind == "v" then return Vector2.new(v[1], v[2]) end
		if kind == "r" then return Rect.new(v[1], v[2], v[3], v[4]) end
		if kind == "c" then return Color3.fromHex(v) end
		if kind == "f" then return Font.new(v[1], Enum.FontWeight[v[2]], v[3] and Enum.FontStyle.Italic or Enum.FontStyle.Normal) end
		if kind == "C" or kind == "N" then
			local keys = {}
			for i, k in v do
				keys[i] = kind == "C" and ColorSequenceKeypoint.new(k[1], Color3.fromHex(k[2])) or NumberSequenceKeypoint.new(k[1], k[2])
			end
			return (kind == "C" and ColorSequence or NumberSequence).new(keys)
		end
		return v
	end
	local function show(v)
		if typeof(v) == "Font" then return v.Family .. " " .. v.Weight.Name .. " " .. v.Style.Name end
		if typeof(v) == "Color3" then return "#" .. v:ToHex() end
		if typeof(v) == "EnumItem" then return v.Name end
		return tostring(v)
	end
	local function hash(s)
		local h = 5381
		for i = 1, #s do h = bit32.band(h * 33 + string.byte(s, i), 0xFFFFFF) end
		return string.format("%x", h)
	end
	-- A value as the engine keeps it (rounded, clamped), tried on an object nobody sees.
	local probes = {}
	local function settled(class, name, v)
		probes[class] = probes[class] or Instance.new(class)
		local p = probes[class]
		local ok, err = pcall(function() p[name] = v end)
		if not ok then return nil, err end
		return p[name]
	end
	-- What an object was last given: property number -> hash, n its name, p what it was in.
	local bases = {}
	local function base(i)
		if bases[i] then return bases[i] end
		local b = {}
		local s, made = i:GetAttribute(LAST), i:GetAttribute(MADE)
		if s then
			for id, h in string.gmatch(s, "(%d+):(%x+)") do b[tonumber(id)] = h end
			b.n, b.p = string.match(s, "n:(%x+)"), string.match(s, "p:(%x+)")
		elseif made then
			pcall(function()
				local m = game:GetService("HttpService"):JSONDecode(made)
				b.n, b.p = hash(m.n), hash(m.p)
				for n = 1, #m.v, 2 do
					local p = props[m.v[n]]
					local v = p and settled(i.ClassName, p.name, value(p.kind, m.v[n + 1]))
					if v ~= nil then b[m.v[n]] = hash(show(v)) end
				end
			end)
		end
		bases[i] = b
		return b
	end
	local function read(i, name)
		local ok, v = pcall(function() return i[name] end)
		if ok then return v end
		return nil
	end
	local function short(v)
		local s = string.gsub(show(v), "%s+", " ")
		return #s > 60 and string.sub(s, 1, 57) .. "..." or s
	end
	local function where(i)
		local s = i.Name
		local p = i.Parent
		while p and p ~= game and p:GetAttribute(MARK) do s = p.Name .. "." .. s; p = p.Parent end
		return s
	end

	-- ---------- where it goes ----------
	local screens = game:GetService("StarterGui")
	local at, parent, root, missing = game, nil, nil, nil
	-- parent: an object to build in (or to look in), instead of a path.
	local path = o.parent and { o.parent.Name } or string.split(o.into or D.into, ".")
	if o.parent then at = o.parent end
	for i, name in o.parent and {} or path do
		local ok, n = pcall(function()
			if at == game then
				local s = game:FindFirstChildWhichIsA(name) or game:FindFirstChild(name)
				return s or game:GetService(name)
			end
			return at:FindFirstChild(name)
		end)
		if not ok or not n then
			if i < #path or at == game or at:IsA("GuiBase2d") then
				return "Nothing was built: " .. table.concat(path, ".") .. " does not exist (" .. name .. " is missing). Give the path of a ScreenGui, a frame or a folder, or StarterGui." .. D.name .. "."
			end
			missing = name
			break
		end
		at = n
	end
	local rootKey = D.root.k
	local function isRoot(i) return i:GetAttribute(MARK) == rootKey and i:GetAttribute(DESIGN) == D.design end
	-- This frame, directly in something. A design file that was renamed gives another DESIGN: at this very place it is the same one.
	local function direct(i)
		local other = nil
		for _, c in i:GetChildren() do
			if isRoot(c) then return c end
			if c:GetAttribute(MARK) == rootKey and c:GetAttribute(DESIGN) then other = other or c end
		end
		return other
	end
	if not missing then
		if at:GetAttribute(MARK) == rootKey and at:GetAttribute(DESIGN) then root, parent = at, at.Parent
		else root, parent = direct(at), at end
	end
	local elsewhere = false
	if not root then
		-- Moved or renamed in Studio since the last time: carry on there. (With into given for this run: only in there.)
		for n, place in { at, o.parent or screens } do
			if place ~= game and place ~= workspace and not (o.into and (missing or n > 1)) then
				for _, i in place:GetDescendants() do
					if isRoot(i) then
						root, parent = i, i.Parent
						elsewhere = not (at == screens and parent.Parent == screens)
						break
					end
				end
			end
			if root then break end
		end
	end
	if not root and not missing then
		-- One layer of a UI that was built whole has its place there, not the one this plan would give it.
		local part = at:GetAttribute(MARK) == rootKey and at or nil
		for _, c in at:GetChildren() do if c:GetAttribute(MARK) == rootKey then part = part or c end end
		if part and o.check then root, parent = part, part.Parent
		elseif part then
			return "Nothing was built: " .. part:GetFullName() .. " is a part of a UI that was built as a whole. Build that whole frame again (only what differs is changed), or give another place with into."
		end
	end
	if o.check and not root and not o.into then
		for _, i in (o.parent or screens):GetDescendants() do
			if i:GetAttribute(MARK) == rootKey then root, parent = i, i.Parent; break end
		end
	end
	local gui
	if not parent or parent == screens then
		-- A ScreenGui of its own.
		local name = missing or D.name
		local holder = missing and at or parent
		gui = parent == screens and holder:FindFirstChild(name) or nil
		if gui then
			root = direct(gui)
		elseif not dry then
			gui = Instance.new("ScreenGui")
			gui.Name = name
			gui.ResetOnSpawn = false
			gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
			if D.screen then gui.ScreenInsets = Enum.ScreenInsets.None end
		end
		parent = gui
		at = holder
	end
	if o.check and not root and parent then
		-- Built by hand: the frame of that name, or the only one there is.
		if parent:IsA("GuiObject") then root = parent
		else
			root = parent:FindFirstChild(D.root.n)
			if not root or not root:IsA("GuiObject") then
				local all = {}
				for _, c in parent:GetChildren() do if c:IsA("GuiObject") then table.insert(all, c) end end
				root = #all == 1 and all[1] or nil
			end
		end
	end
	if o.check and not root then return "Nothing to compare: there is no " .. D.root.n .. " in " .. table.concat(path, ".") .. "." end

	-- ---------- what is there already ----------
	local have, mine, ours, frozen = {}, {}, {}, {}
	local all, home, same, busy = {}, {}, {}, {}
	local function look(i, h)
		for _, c in i:GetChildren() do
			local key = c:GetAttribute(MARK)
			if key and not c:GetAttribute(DESIGN) then
				table.insert(all, c)
				home[c] = h
				same[key] = same[key] or {}
				table.insert(same[key], c)
				if c:GetAttribute(KEEP) then frozen[c] = true else look(c, c) end
			elseif not key and not c:IsA("LayerCollector") then
				look(c, h)
			end
		end
	end
	-- Of several objects with the same mark the others are copies the user made, and theirs: ours is the one that is where
	-- it was made, and what is in a copy belongs to that copy.
	local function original(key)
		if have[key] == nil and same[key] then
			local best, score = false, 0
			busy[key] = true
			for _, c in same[key] do
				local h = home[c]
				local k = h:GetAttribute(MARK)
				if h == root or busy[k] or original(k) == h then
					local inside = c.Parent:GetAttribute(MARK)
					local s = inside and hash(inside) == base(c).p and 2 or 1
					if s > score then best, score = c, s end
				end
			end
			busy[key] = nil
			have[key] = best
		end
		return have[key] or nil
	end
	if root then
		if root:GetAttribute(KEEP) and not o.check then
			return "Nothing was changed: " .. root:GetFullName() .. " is marked " .. KEEP .. "."
		end
		have[rootKey] = root
		look(root, root)
		for _, c in all do
			if original(c:GetAttribute(MARK)) == c then
				table.insert(mine, c)
				ours[c] = true
			end
		end
	end

	-- node -> object, for the measuring afterwards
	local match = {}
	local function apply(i, node, fresh, within)
		local last, now = base(i), {}
		local unknown = next(last) == nil
		local touched = {}
		for n = 1, #node.p, 2 do
			local id = node.p[n]
			local p = props[id]
			local want, err = settled(i.ClassName, p.name, value(p.kind, node.p[n + 1]))
			if want == nil then
				table.insert(problems, where(i) .. "." .. p.name .. ": " .. tostring(err))
				continue
			end
			local old = i[p.name]
			local a, b = show(old), show(want)
			local h = hash(b)
			if p.name == "Image" and node.i then
				if b == "" and a ~= "" then
					found[node.i] = a
					now[id] = last[id]
					continue
				elseif b == "" then
					waiting[node.i] = true
				end
			end
			if a == b then
				now[id] = h
			elseif not fresh and only and p.part ~= only then
				now[id] = last[id]
			elseif not fresh and not o.force and (unknown or (last[id] and last[id] ~= hash(a) and last[id] == h)) then
				now[id] = h
				table.insert(kept, where(i) .. "." .. p.name .. " = " .. short(old) .. " (design: " .. short(want) .. ")")
			else
				now[id] = h
				if not fresh then table.insert(touched, p.name .. " " .. short(old) .. " -> " .. short(want)) end
				if not dry then i[p.name] = want end
			end
		end
		-- Set by a former run, no longer in the design.
		for id, h in last do
			local p = props[id]
			local is = p and read(i, p.name)
			if p and is ~= nil and not now[id] and not fresh then
				local a = show(is)
				local again = false
				for n = 1, #node.p, 2 do if props[node.p[n]].name == p.name then again = true end end
				if again or (only and p.part ~= only) then
					if not again then now[id] = h end
				elseif h == hash(a) or o.force then
					if not dry then i:ResetPropertyToDefault(p.name) end
					table.insert(touched, p.name .. " " .. short(a) .. " -> its default")
				end
			end
		end
		now.n, now.p = hash(node.n), hash(within or "")
		if i.Name ~= node.n and i ~= root then
			if only and only ~= "L" and not fresh then
				now.n = last.n
			elseif not fresh and not o.force and (unknown or last.n == now.n) then
				table.insert(kept, where(i) .. " (its name; design: " .. node.n .. ")")
			else
				if not fresh then table.insert(touched, "Name -> " .. node.n) end
				if not dry then i.Name = node.n end
			end
		end
		if #touched > 0 then table.insert(changed, where(i) .. ": " .. table.concat(touched, ", ")) end
		if not dry then
			local s = {}
			for id, h in now do table.insert(s, id .. ":" .. h) end
			table.sort(s)
			i:SetAttribute(MARK, node.k)
			i:SetAttribute(LAST, table.concat(s, ";"))
			i:SetAttribute(MADE, nil)
		end
	end

	local seen, leaving = {}, {}
	local function sync(node, into, within)
		count += 1
		if count % 200 == 0 then task.wait() end
		local i = have[node.k] or nil
		if i then seen[i] = true end
		local was = i and base(i).p
		if i and frozen[i] then
			table.insert(kept, where(i) .. " (marked " .. KEEP .. ")")
			for _, d in i:GetDescendants() do seen[d] = true end
			return
		end
		if i and i.ClassName ~= node.c and only then
			table.insert(problems, where(i) .. " should be a " .. node.c .. " now: run it without update to change that")
		elseif i and i.ClassName ~= node.c then
			table.insert(changed, where(i) .. ": " .. i.ClassName .. " -> " .. node.c)
			if not dry then
				-- With all it had, also what was changed in Studio.
				local fresh = Instance.new(node.c)
				fresh.Name = i.Name
				for _, p in props do
					-- (A GuiObject's old Transparency stands for several others.)
					if p.name ~= "Source" and p.name ~= "Transparency" then pcall(function() fresh[p.name] = i[p.name] end) end
				end
				for _, name in { "Visible", "Active", "Interactable", "Selectable", "SelectionOrder", "SelectionGroup", "AutoLocalize", "Archivable" } do
					pcall(function() fresh[name] = i[name] end)
				end
				for k, v in i:GetAttributes() do fresh:SetAttribute(k, v) end
				for _, t in i:GetTags() do fresh:AddTag(t) end
				for _, c in i:GetChildren() do c.Parent = fresh end
				bases[fresh] = base(i)
				ours[fresh], seen[fresh] = true, true
				fresh.Parent = i.Parent
				if i == root then root = fresh end
				i:Destroy()
				i = fresh
				apply(i, node, false, within)
			end
		elseif i then
			apply(i, node, false, within)
		else
			table.insert(new, node.n)
			if dry then
				for _, c in node.s or {} do sync(c, nil, node.k) end
				return
			end
			local ok, made = pcall(Instance.new, node.c)
			if not ok then table.insert(problems, node.c .. " is not in this version of Studio (" .. node.n .. ")") return end
			i = made
			i.Name = node.n
			apply(i, node, true, within)
			if into then i.Parent = into else root = i end
		end
		if into and i.Parent ~= into and i.Parent and i.Parent:GetAttribute(MARK) and not (only and only ~= "L") then
			if o.force or was ~= hash(within) then
				table.insert(changed, where(i) .. ": moved into " .. into.Name)
				leaving[i] = true
				if not dry then i.Parent = into end
			else
				table.insert(kept, where(i) .. " (moved there; design: in " .. into.Name .. ")")
			end
		end
		match[node] = i
		for _, c in node.s or {} do sync(c, i, node.k) end
	end

	-- ---------- where everything comes out ----------
	local function measure()
		local host = Instance.new("Frame")
		host.Size = UDim2.fromOffset(D.size[1], D.size[2])
		local copy = root:Clone()
		if not copy then return nil end
		local a, b = root:GetDescendants(), copy:GetDescendants()
		local twin = { [root] = copy }
		if #a ~= #b then return nil end
		for i, x in a do twin[x] = b[i] end
		copy.AnchorPoint = Vector2.zero
		copy.Position = UDim2.new()
		copy.AutomaticSize = Enum.AutomaticSize.None
		copy.Size = host.Size
		for _, c in copy:GetChildren() do if c:IsA("UIScale") then c.Scale = 1 end end
		-- Text has no size until it is on a screen: labels get the size the design gave them.
		for node, i in match do
			local t = twin[i]
			if t and node.b and t:IsA("GuiObject") and (t:IsA("TextLabel") or t:IsA("TextButton")) and t.AutomaticSize ~= Enum.AutomaticSize.None and t.Text ~= "" then
				local s = t:FindFirstChildWhichIsA("UIScale")
				local k = s and s.Scale or 1
				local auto = t.AutomaticSize
				t.AutomaticSize = Enum.AutomaticSize.None
				t.Size = UDim2.new(auto == Enum.AutomaticSize.Y and t.Size.X or UDim.new(0, node.b[3] / k), auto == Enum.AutomaticSize.X and t.Size.Y or UDim.new(0, node.b[4] / k))
			end
		end
		copy.Parent = host
		local good, bad = 0, {}
		local zero = host.AbsolutePosition
		for node, i in match do
			local t = twin[i]
			if node.b and t and t:IsA("GuiObject") then
				local p, s = t.AbsolutePosition - zero, t.AbsoluteSize
				local room = node.l and 2.5 or 1.6
				local is = { p.X, p.Y, s.X, s.Y }
				local off = {}
				for n, w in { "x", "y", "width", "height" } do
					if math.abs(is[n] - node.b[n]) > room then table.insert(off, string.format("%s %d (design %d)", w, math.round(is[n]), math.round(node.b[n]))) end
				end
				if #off == 0 then good += 1 else table.insert(bad, { node.o or 0, where(i) .. ": " .. table.concat(off, ", ") }) end
			end
		end
		host:Destroy()
		table.sort(bad, function(x, y) return x[1] < y[1] end)
		return good, bad
	end
	local function readable()
		-- Text that comes out wider or on more lines than the design has it.
		local Text = game:GetService("TextService")
		local bad, left = {}, 0
		local stop = os.clock() + 12
		for node, i in match do
			if node.t and (i:IsA("TextLabel") or i:IsA("TextButton") or i:IsA("TextBox")) and not i.TextScaled and i.Text ~= "" and left < 400 then
				left += 1
				task.spawn(function()
					pcall(function()
						local s = i:FindFirstChildWhichIsA("UIScale")
						local k = s and s.Scale or 1
						local q = Instance.new("GetTextBoundsParams")
						q.Text = i.Text; q.Font = i.FontFace; q.Size = i.TextSize; q.RichText = i.RichText
						q.Width = i.TextWrapped and math.ceil(node.b[3] / k) + 1 or 100000
						local r = Text:GetTextBoundsAsync(q)
						local lines = math.round(r.Y / i.TextSize)
						if i.TextWrapped and lines > node.t then
							table.insert(bad, string.format("%s: %d lines (design %d)", where(i), lines, node.t))
						elseif not i.TextWrapped and r.X * k > node.b[3] * 1.05 + 3 then
							table.insert(bad, string.format("%s: %d wide (design %d)", where(i), r.X * k, node.b[3]))
						end
					end)
					left -= 1
				end)
			end
		end
		while left > 0 and os.clock() < stop do task.wait() end
		table.sort(bad)
		return bad
	end

	local out = {}
	local function list(title, t, most)
		if #t == 0 then return end
		table.insert(out, title)
		for i = 1, math.min(#t, most or 30) do table.insert(out, "- " .. t[i]) end
		if #t > (most or 30) then table.insert(out, "- and " .. (#t - (most or 30)) .. " more") end
	end
	local function pictures()
		local w = {}
		for id in waiting do table.insert(w, (D.pictures[id] or id) .. " (" .. id .. ")") end
		table.sort(w)
		list("Pictures without an uploaded image yet (they stay empty):", w)
		local f = {}
		for id, a in found do table.insert(f, id .. " = " .. a) end
		list("Pictures that were given an image in Studio, not known to the design yet:", f)
	end

	-- ---------- compare only ----------
	if o.check then
		local lost, differ = {}, {}
		local function pair(node, i)
			match[node] = i
			local used = {}
			for n = 1, #node.p, 2 do
				local p = props[node.p[n]]
				if p.part ~= "L" and p.name ~= "Image" then
					local ok, is = pcall(function() return i[p.name] end)
					local want = settled(node.c, p.name, value(p.kind, node.p[n + 1]))
					if ok and want ~= nil and show(is) ~= show(want) and not (type(is) == "number" and math.abs(is - want) < 0.02) then
						table.insert(differ, where(i) .. "." .. p.name .. " is " .. short(is) .. " (design: " .. short(want) .. ")")
					end
				end
			end
			for _, c in node.s or {} do
				local t = have[c.k] or nil
				if not t then
					for _, x in i:GetChildren() do
						if not used[x] and not x:GetAttribute(MARK) and (x.Name == c.n or (not c.b and x.ClassName == c.c)) and x:IsA("GuiObject") == (c.b ~= nil or c.g ~= nil) then t = x; break end
					end
				end
				if t then used[t] = true; pair(c, t)
				elseif c.c ~= "LocalScript" and c.c ~= "UIScale" and c.c ~= "UIAspectRatioConstraint" then table.insert(lost, c.n .. " (" .. c.c .. ") in " .. where(i)) end
			end
		end
		pair(D.root, root)
		local good, bad = measure()
		if not good then return "This UI cannot be measured: some of it is not Archivable." end
		table.insert(out, string.format("%s against the design: %d of %d objects are where the design has them.", root:GetFullName(), good, good + #bad))
		local b = {}
		for _, x in bad do table.insert(b, x[2]) end
		list("In another place or size (pixels, at the design's size of " .. D.size[1] .. " x " .. D.size[2] .. "):", b, 60)
		list("Looks different:", differ, 60)
		list("Not there:", lost, 40)
		local reads = readable()
		list("Text that comes out differently:", reads, 30)
		if #b + #differ + #lost + #reads == 0 then table.insert(out, "Nothing is different.") end
		return table.concat(out, "\n")
	end

	-- ---------- build or update ----------
	local first = root == nil
	local step = nil
	local inPlace = not dry and (not parent or parent:IsDescendantOf(game) or parent == gui)
	if inPlace then pcall(function() step = History:TryBeginRecording("Superpencil: " .. D.name) end) end
	local ok, err = xpcall(function()
		sync(D.root, nil, nil)
		if not only then
			local stays = {}
			for _, i in mine do
				if not seen[i] and i.Parent then
					local theirs = 0
					for _, d in i:GetDescendants() do
						if not ours[d] or frozen[d] or (seen[d] and not leaving[d]) then theirs += 1 end
					end
					local p = i.Parent
					while p and p ~= root and not stays[p] do p = p.Parent end
					if p and stays[p] then
						stays[i] = true
					elseif frozen[i] then
						table.insert(kept, where(i) .. " (gone from the design, but marked " .. KEEP .. ")")
					elseif theirs > 0 then
						stays[i] = true
						table.insert(kept, where(i) .. " (gone from the design, but " .. theirs .. " of your own objects are in it, so all of it stays)")
					else
						table.insert(removed, where(i))
						if not dry then i:Destroy() end
					end
				end
			end
		end
		if dry then return end
		root:SetAttribute(DESIGN, D.design)
		if D.fit then
			-- As it will look on a screen the size of the view right now; in the game the FitToScreen script does this.
			local view = workspace.CurrentCamera and workspace.CurrentCamera.ViewportSize or Vector2.new(1920, 1080)
			local s = root:FindFirstChild("FitScale")
			if s and view.X > 100 then
				local k = D.screen and math.min(view.X / D.size[1], view.Y / D.size[2]) or math.min(view.X / 1920, view.Y / 1080)
				s.Scale = k
				if D.screen then root.Size = UDim2.fromScale(1 / k, 1 / k) end
			end
		end
		if first then
			root.Parent = parent or gui
			if gui and not gui.Parent then gui.Parent = at end
		end
	end, function(e) return tostring(e) .. "\n" .. debug.traceback() end)
	if step then
		pcall(function() History:FinishRecording(step, ok and Enum.FinishRecordingOperation.Commit or Enum.FinishRecordingOperation.Cancel) end)
	elseif inPlace then
		pcall(function() History:SetWaypoint("Superpencil: " .. D.name) end)
	end
	if not ok then return "It stopped with an error" .. (step and ", and nothing was changed" or "") .. ": " .. err end

	local numbers = string.format("%d objects: %d new, %d changed, %d removed, %d kept as they are in Studio", count, #new, #changed, #removed, #kept)
	if dry then
		table.insert(out, "Nothing was changed. It would be " .. numbers .. ".")
	else
		table.insert(out, (first and "Built " or "Updated ") .. root:GetFullName() .. ". " .. numbers .. ".")
	end
	if elsewhere then table.insert(out, "It was found there, not in " .. table.concat(path, ".") .. " (into = \"...\" builds another one).") end
	if dry and #new > 0 and #new < count then list("New:", new) end
	if not first then list("Changed:", changed) end
	list("Removed:", removed)
	list("Kept, because it was changed in Studio (force = true takes the design's):", kept)
	list("Problems:", problems)
	pictures()
	if not dry then
		local good, bad = measure()
		if good then
			table.insert(out, #bad == 0 and "Measured: all " .. good .. " layers are where the design has them." or string.format("Measured: %d of %d layers are where the design has them. Not:", good, good + #bad))
			for i = 1, math.min(#bad, 20) do table.insert(out, "- " .. bad[i][2]) end
			if #bad > 20 then table.insert(out, "- and " .. (#bad - 20) .. " more") end
		end
		list("Text that comes out differently in Roblox:", readable(), 15)
	end
	return table.concat(out, "\n")
end
`;

/** Keeps the interface in its shape on every screen. Its first lines are settings the user may change. */
export function fitScript(name: string, w: number, h: number, screen: boolean): string {
  const title = name.replace(/[^\w .-]+/g, ' ').trim() || 'this interface';
  if (screen)
    return `-- Keeps ${title} in the shape it was designed in, on every screen. Made by Superpencil.
local DESIGN = Vector2.new(${w}, ${h}) -- the size it was designed at
local SMALLEST, LARGEST = 0.2, 4 -- how far it may shrink and grow

local root = script.Parent
local scale = root:WaitForChild("FitScale")
local space = root.Parent

local function fit()
	local size = space.AbsoluteSize
	if size.X < 1 or size.Y < 1 then return end
	local k = math.clamp(math.min(size.X / DESIGN.X, size.Y / DESIGN.Y), SMALLEST, LARGEST)
	scale.Scale = k
	root.Size = UDim2.fromScale(1 / k, 1 / k)
end

space:GetPropertyChangedSignal("AbsoluteSize"):Connect(fit)
fit()
`;
  return `-- Makes ${title} smaller and larger with the screen. Made by Superpencil.
local DESIGN = Vector2.new(${w}, ${h}) -- its own size
local SCREEN = Vector2.new(1920, 1080) -- the screen it has that size on
local SMALLEST, LARGEST = 0.6, 4 -- how far it may shrink and grow
local FILL = 0.94 -- it never takes more of the screen than this

local root = script.Parent
local scale = root:WaitForChild("FitScale")
local space = root.Parent

local function fit()
	local size = space.AbsoluteSize
	if size.X < 1 or size.Y < 1 then return end
	local k = math.clamp(math.min(size.X / SCREEN.X, size.Y / SCREEN.Y), SMALLEST, LARGEST)
	scale.Scale = math.min(k, size.X * FILL / DESIGN.X, size.Y * FILL / DESIGN.Y)
end

space:GetPropertyChangedSignal("AbsoluteSize"):Connect(fit)
fit()
`;
}
