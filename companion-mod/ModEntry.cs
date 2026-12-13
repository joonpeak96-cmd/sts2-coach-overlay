using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading;
using MegaCrit.Sts2.Core.Modding;

namespace SpireCoachTelemetry;

/// <summary>
/// Read-only companion mod for Slay the Spire 2.
/// Polls live combat and reward state via defensive reflection (never mutating game state)
/// and atomically writes spire_coach_live.json into the active STS2 profile directory.
/// </summary>
[ModInitializer("ModLoaded")]
public static class ModEntry
{
    private static Timer? _pollTimer;
    private static int _isPolling;
    private static string _lastSerialized = string.Empty;

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    public static void ModLoaded()
    {
        if (_pollTimer != null) return;
        // Poll every 450ms on a background thread; strictly read-only inspection
        _pollTimer = new Timer(_ => SafePollTick(), null, TimeSpan.FromSeconds(2), TimeSpan.FromMilliseconds(450));
    }

    private static void SafePollTick()
    {
        if (Interlocked.Exchange(ref _isPolling, 1) == 1) return;
        try
        {
            var snapshot = CollectTelemetrySnapshot();
            if (snapshot == null) return;

            var json = JsonSerializer.Serialize(snapshot, JsonOptions);
            if (string.Equals(json, _lastSerialized, StringComparison.Ordinal)) return;

            var outputPath = ResolveTelemetryOutputPath();
            if (string.IsNullOrWhiteSpace(outputPath)) return;

            AtomicWriteText(outputPath, json);
            _lastSerialized = json;
        }
        catch
        {
            // Strictly defensive: never interfere with gameplay or crash the host process.
        }
        finally
        {
            Interlocked.Exchange(ref _isPolling, 0);
        }
    }

    private static TelemetryPayload? CollectTelemetrySnapshot()
    {
        var sts2Asm = AppDomain.CurrentDomain
            .GetAssemblies()
            .FirstOrDefault(a => string.Equals(a.GetName().Name, "sts2", StringComparison.OrdinalIgnoreCase));
        if (sts2Asm == null) return null;

        var runManager = GetSingletonInstance(sts2Asm, "MegaCrit.Sts2.Core.Runs.RunManager");
        var combatManager = GetSingletonInstance(sts2Asm, "MegaCrit.Sts2.Core.Combat.CombatManager");

        var runState = ReadMember(runManager, "State", "RunState", "DebugOnlyGetState");
        var combatState = ReadMember(combatManager, "CombatState", "State", "DebugOnlyGetState");

        if (runState == null && combatState == null) return null;

        var localPlayer = ExtractLocalPlayer(runState, combatState);
        var payload = new TelemetryPayload
        {
            SchemaVersion = 1,
            TimestampUtc = DateTime.UtcNow.ToString("O"),
            InCombat = combatState != null,
            ActIndex = ReadInt(runState, "CurrentActIndex", "ActIndex"),
            Floor = ReadInt(runState, "TotalFloor", "Floor", "ActFloor"),
            AscensionLevel = ReadInt(runState, "AscensionLevel"),
            Gold = ReadInt(localPlayer, "Gold"),
            CurrentHp = ReadInt(localPlayer, "Creature.CurrentHp", "CurrentHp"),
            MaxHp = ReadInt(localPlayer, "Creature.MaxHp", "MaxHp"),
            Character = ExtractId(ReadMember(localPlayer, "Character", "CharacterId")),
            OfferedCardRewards = ExtractOfferedCardRewards(runManager, runState),
        };

        if (combatState != null)
        {
            var playerCombatState = ReadMember(localPlayer, "PlayerCombatState", "CombatState") ?? combatState;
            var playerCreature = ReadMember(localPlayer, "Creature") ?? localPlayer;

            payload.Combat = new LiveCombatPayload
            {
                RoundNumber = ReadInt(combatState, "RoundNumber", "TurnNumber", "Turn"),
                Energy = ReadInt(playerCombatState, "Energy", "CurrentEnergy"),
                MaxEnergy = ReadInt(playerCombatState, "MaxEnergy"),
                Stars = ReadInt(playerCombatState, "Stars", "CurrentStars"),
                PlayerBlock = ReadInt(playerCreature, "Block"),
                PlayerPowers = ExtractPowers(playerCreature),
                Hand = ExtractCardPile(playerCombatState, "Hand"),
                DrawPile = ExtractCardPile(playerCombatState, "DrawPile"),
                DiscardPile = ExtractCardPile(playerCombatState, "DiscardPile"),
                ExhaustPile = ExtractCardPile(playerCombatState, "ExhaustPile"),
                Enemies = ExtractEnemies(combatState),
            };
        }

        return payload;
    }

    private static object? GetSingletonInstance(Assembly asm, string typeName)
    {
        var type = asm.GetType(typeName);
        if (type == null) return null;

        foreach (var propName in new[] { "Instance", "Current", "Singleton" })
        {
            var prop = type.GetProperty(propName, BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static);
            if (prop != null)
            {
                try { return prop.GetValue(null); } catch { }
            }
            var field = type.GetField(propName, BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static);
            if (field != null)
            {
                try { return field.GetValue(null); } catch { }
            }
        }
        return null;
    }

    private static object? ExtractLocalPlayer(object? runState, object? combatState)
    {
        var direct = ReadMember(runState, "LocalPlayer", "Player");
        if (direct != null) return direct;

        var players = ReadMember(runState, "Players") ?? ReadMember(combatState, "Players");
        if (players is IEnumerable enumerable)
        {
            foreach (var p in enumerable)
            {
                if (p != null) return p;
            }
        }
        return null;
    }

    private static List<CardEntryPayload> ExtractCardPile(object? container, string pileName)
    {
        var result = new List<CardEntryPayload>();
        var pileObj = ReadMember(container, pileName);
        var cardsObj = ReadMember(pileObj, "Cards") ?? pileObj;

        if (cardsObj is not IEnumerable enumerable) return result;
        foreach (var card in enumerable)
        {
            if (card == null) continue;
            var id = ExtractId(card);
            if (string.IsNullOrWhiteSpace(id)) continue;

            var enchObj = ReadMember(card, "Enchantment");
            result.Add(new CardEntryPayload
            {
                Id = id,
                UpgradeLevel = ReadInt(card, "CurrentUpgradeLevel", "UpgradeLevel") ?? 0,
                Cost = ReadInt(card, "EnergyCost.Canonical", "EnergyCost.Current", "Cost"),
                Enchantment = enchObj != null ? ExtractId(enchObj) : null,
            });
        }
        return result;
    }

    private static List<EnemyPayload> ExtractEnemies(object combatState)
    {
        var result = new List<EnemyPayload>();
        var enemiesObj = ReadMember(combatState, "Enemies", "HittableEnemies", "AliveEnemies");
        if (enemiesObj is not IEnumerable enumerable) return result;

        foreach (var enemy in enumerable)
        {
            if (enemy == null) continue;
            var isAlive = ReadBool(enemy, "IsAlive");
            if (isAlive == false) continue;

            var monster = ReadMember(enemy, "Monster") ?? enemy;
            var intent = ReadMember(monster, "NextMove", "CurrentIntent", "Intent");

            result.Add(new EnemyPayload
            {
                Id = ExtractId(monster),
                Name = ReadString(enemy, "Name") ?? ReadString(monster, "Title", "Name") ?? ExtractId(monster),
                CurrentHp = ReadInt(enemy, "CurrentHp") ?? 0,
                MaxHp = ReadInt(enemy, "MaxHp") ?? 0,
                Block = ReadInt(enemy, "Block") ?? 0,
                IntentType = ReadString(intent, "IntentType", "Type") ?? intent?.GetType().Name ?? "Unknown",
                IntentDamage = ReadInt(intent, "SingleDamage", "Damage", "BaseDamage") ?? 0,
                IntentHits = ReadInt(intent, "Repeats", "HitCount", "Hits") ?? 1,
                IntentBlock = ReadInt(intent, "Block") ?? 0,
                Powers = ExtractPowers(enemy),
            });
        }
        return result;
    }

    private static List<PowerPayload> ExtractPowers(object? creature)
    {
        var result = new List<PowerPayload>();
        var powersObj = ReadMember(creature, "Powers");
        if (powersObj is not IEnumerable enumerable) return result;

        foreach (var power in enumerable)
        {
            if (power == null) continue;
            var id = ExtractId(power);
            if (string.IsNullOrWhiteSpace(id)) continue;
            result.Add(new PowerPayload
            {
                Id = id,
                Amount = ReadInt(power, "Amount", "Stacks") ?? 0,
            });
        }
        return result;
    }

    private static List<string> ExtractOfferedCardRewards(object? runManager, object? runState)
    {
        var result = new List<string>();
        var rewardsObj = ReadMember(runManager, "CurrentRewards", "ActiveCardReward")
                         ?? ReadMember(runState, "CurrentRewards", "PendingCardChoices");
        if (rewardsObj is not IEnumerable enumerable) return result;

        foreach (var item in enumerable)
        {
            var id = ExtractId(item);
            if (!string.IsNullOrWhiteSpace(id)) result.Add(id);
        }
        return result;
    }

    private static string ExtractId(object? obj)
    {
        if (obj == null) return string.Empty;
        if (obj is string s) return s;

        var idObj = ReadMember(obj, "Id", "ModelId", "Entry");
        if (idObj is string idStr) return idStr;
        if (idObj != null)
        {
            var entry = ReadString(idObj, "Entry", "FullName");
            if (!string.IsNullOrWhiteSpace(entry)) return entry;
            var s2 = idObj.ToString();
            if (!string.IsNullOrWhiteSpace(s2)) return s2;
        }
        return obj.GetType().Name;
    }

    private static object? ReadMember(object? target, params string[] paths)
    {
        if (target == null) return null;
        foreach (var path in paths)
        {
            object? current = target;
            foreach (var segment in path.Split('.'))
            {
                if (current == null) break;
                var type = current.GetType();
                const BindingFlags flags = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;

                var prop = type.GetProperty(segment, flags);
                if (prop != null && prop.GetIndexParameters().Length == 0)
                {
                    try { current = prop.GetValue(current); continue; } catch { current = null; break; }
                }

                var field = type.GetField(segment, flags);
                if (field != null)
                {
                    try { current = field.GetValue(current); continue; } catch { current = null; break; }
                }

                var method = type.GetMethod(segment, flags, null, Type.EmptyTypes, null);
                if (method != null)
                {
                    try { current = method.Invoke(current, null); continue; } catch { current = null; break; }
                }

                current = null;
                break;
            }
            if (current != null) return current;
        }
        return null;
    }

    private static int? ReadInt(object? target, params string[] paths)
    {
        var val = ReadMember(target, paths);
        return val switch
        {
            int i => i,
            long l => (int)l,
            float f => (int)MathF.Floor(f),
            double d => (int)Math.Floor(d),
            decimal m => (int)Math.Floor(m),
            _ => null
        };
    }

    private static bool? ReadBool(object? target, params string[] paths)
    {
        return ReadMember(target, paths) is bool b ? b : null;
    }

    private static string? ReadString(object? target, params string[] paths)
    {
        return ReadMember(target, paths)?.ToString();
    }

    private static string? ResolveTelemetryOutputPath()
    {
        var customDir = Environment.GetEnvironmentVariable("STS2_SAVE_DIR");
        if (!string.IsNullOrWhiteSpace(customDir) && Directory.Exists(customDir))
        {
            return Path.Combine(customDir, "spire_coach_live.json");
        }

        var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        var sts2Root = Path.Combine(appData, "SlayTheSpire2");
        if (!Directory.Exists(sts2Root))
        {
            var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            sts2Root = Path.Combine(home, ".local", "share", "SlayTheSpire2");
        }

        if (!Directory.Exists(sts2Root)) return null;

        // Locate the most recently modified saves/ directory across Steam profiles
        string? bestDir = null;
        DateTime bestTime = DateTime.MinValue;

        foreach (var savesDir in Directory.EnumerateDirectories(sts2Root, "saves", SearchOption.AllDirectories))
        {
            var info = new DirectoryInfo(savesDir);
            if (info.LastWriteTimeUtc >= bestTime)
            {
                bestTime = info.LastWriteTimeUtc;
                bestDir = savesDir;
            }
        }

        return Path.Combine(bestDir ?? sts2Root, "spire_coach_live.json");
    }

    private static void AtomicWriteText(string destinationPath, string contents)
    {
        var dir = Path.GetDirectoryName(destinationPath);
        if (!string.IsNullOrWhiteSpace(dir)) Directory.CreateDirectory(dir);

        var tempPath = $"{destinationPath}.{Environment.ProcessId}.tmp";
        File.WriteAllText(tempPath, contents);
        File.Move(tempPath, destinationPath, overwrite: true);
    }

    private sealed class TelemetryPayload
    {
        [JsonPropertyName("schema_version")] public int SchemaVersion { get; set; }
        [JsonPropertyName("timestamp_utc")] public string TimestampUtc { get; set; } = string.Empty;
        [JsonPropertyName("in_combat")] public bool InCombat { get; set; }
        [JsonPropertyName("character")] public string? Character { get; set; }
        [JsonPropertyName("act_index")] public int? ActIndex { get; set; }
        [JsonPropertyName("floor")] public int? Floor { get; set; }
        [JsonPropertyName("ascension_level")] public int? AscensionLevel { get; set; }
        [JsonPropertyName("current_hp")] public int? CurrentHp { get; set; }
        [JsonPropertyName("max_hp")] public int? MaxHp { get; set; }
        [JsonPropertyName("gold")] public int? Gold { get; set; }
        [JsonPropertyName("offered_card_rewards")] public List<string>? OfferedCardRewards { get; set; }
        [JsonPropertyName("combat")] public LiveCombatPayload? Combat { get; set; }
    }

    private sealed class LiveCombatPayload
    {
        [JsonPropertyName("round_number")] public int? RoundNumber { get; set; }
        [JsonPropertyName("energy")] public int? Energy { get; set; }
        [JsonPropertyName("max_energy")] public int? MaxEnergy { get; set; }
        [JsonPropertyName("stars")] public int? Stars { get; set; }
        [JsonPropertyName("player_block")] public int? PlayerBlock { get; set; }
        [JsonPropertyName("player_powers")] public List<PowerPayload> PlayerPowers { get; set; } = new();
        [JsonPropertyName("hand")] public List<CardEntryPayload> Hand { get; set; } = new();
        [JsonPropertyName("draw_pile")] public List<CardEntryPayload> DrawPile { get; set; } = new();
        [JsonPropertyName("discard_pile")] public List<CardEntryPayload> DiscardPile { get; set; } = new();
        [JsonPropertyName("exhaust_pile")] public List<CardEntryPayload> ExhaustPile { get; set; } = new();
        [JsonPropertyName("enemies")] public List<EnemyPayload> Enemies { get; set; } = new();
    }

    private sealed class CardEntryPayload
    {
        [JsonPropertyName("id")] public string Id { get; set; } = string.Empty;
        [JsonPropertyName("upgrade_level")] public int UpgradeLevel { get; set; }
        [JsonPropertyName("cost")] public int? Cost { get; set; }
        [JsonPropertyName("enchantment")] public string? Enchantment { get; set; }
    }

    private sealed class EnemyPayload
    {
        [JsonPropertyName("id")] public string Id { get; set; } = string.Empty;
        [JsonPropertyName("name")] public string Name { get; set; } = string.Empty;
        [JsonPropertyName("current_hp")] public int CurrentHp { get; set; }
        [JsonPropertyName("max_hp")] public int MaxHp { get; set; }
        [JsonPropertyName("block")] public int Block { get; set; }
        [JsonPropertyName("intent_type")] public string IntentType { get; set; } = string.Empty;
        [JsonPropertyName("intent_damage")] public int IntentDamage { get; set; }
        [JsonPropertyName("intent_hits")] public int IntentHits { get; set; } = 1;
        [JsonPropertyName("intent_block")] public int IntentBlock { get; set; }
        [JsonPropertyName("powers")] public List<PowerPayload> Powers { get; set; } = new();
    }

    private sealed class PowerPayload
    {
        [JsonPropertyName("id")] public string Id { get; set; } = string.Empty;
        [JsonPropertyName("amount")] public int Amount { get; set; }
    }
}
