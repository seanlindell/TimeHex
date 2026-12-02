-- Append runtime-supported IANA names missing from 0010, including modern
-- spellings omitted by legacy ICU enumeration and the UTC identifiers.
-- Keep the original ids (and every settings and history reference) intact.
INSERT INTO "time_zones" ("name")
SELECT seed.name
FROM (
    VALUES
        ('America/Argentina/Buenos_Aires', 1),
        ('America/Argentina/Catamarca', 2),
        ('America/Argentina/Cordoba', 3),
        ('America/Argentina/Jujuy', 4),
        ('America/Argentina/Mendoza', 5),
        ('America/Indiana/Indianapolis', 6),
        ('America/Kentucky/Louisville', 7),
        ('America/Nuuk', 8),
        ('Asia/Ho_Chi_Minh', 9),
        ('Asia/Kathmandu', 10),
        ('Asia/Kolkata', 11),
        ('Asia/Yangon', 12),
        ('Atlantic/Faroe', 13),
        ('CST6CDT', 14),
        ('EST5EDT', 15),
        ('Etc/GMT', 16),
        ('Etc/GMT+1', 17),
        ('Etc/GMT+10', 18),
        ('Etc/GMT+11', 19),
        ('Etc/GMT+12', 20),
        ('Etc/GMT+2', 21),
        ('Etc/GMT+3', 22),
        ('Etc/GMT+4', 23),
        ('Etc/GMT+5', 24),
        ('Etc/GMT+6', 25),
        ('Etc/GMT+7', 26),
        ('Etc/GMT+8', 27),
        ('Etc/GMT+9', 28),
        ('Etc/GMT-1', 29),
        ('Etc/GMT-10', 30),
        ('Etc/GMT-11', 31),
        ('Etc/GMT-12', 32),
        ('Etc/GMT-13', 33),
        ('Etc/GMT-14', 34),
        ('Etc/GMT-2', 35),
        ('Etc/GMT-3', 36),
        ('Etc/GMT-4', 37),
        ('Etc/GMT-5', 38),
        ('Etc/GMT-6', 39),
        ('Etc/GMT-7', 40),
        ('Etc/GMT-8', 41),
        ('Etc/GMT-9', 42),
        ('Etc/UTC', 43),
        ('Europe/Kyiv', 44),
        ('MST7MDT', 45),
        ('PST8PDT', 46),
        ('Pacific/Kanton', 47),
        ('UTC', 48),
        ('Africa/Asmara', 49),
        ('America/Atikokan', 50),
        ('Pacific/Chuuk', 51),
        ('Pacific/Pohnpei', 52),
        ('GMT', 53)
) AS seed(name, ordinal)
WHERE NOT EXISTS (SELECT 1 FROM "time_zones" AS existing WHERE existing.name = seed.name)
ORDER BY seed.ordinal
ON CONFLICT ("name") DO NOTHING;
