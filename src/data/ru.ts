// Some OpenDota stat labels and two tooltips are missing from the Russian snapshot.
const labels: Record<string,string> = {
  'Strength':'к силе','Agility':'к ловкости','Intelligence':'к интеллекту','Movement Speed':'к скорости передвижения',
  'TOWN PORTAL SCROLL COOLDOWN':'Перезарядка телепорта','TOWN PORTAL SCROLL CHANNEL TIME':'Время телепортации',
  'Move Speed (Ranged Heroes)':'к скорости для героев дальнего боя','Move Speed (Melee Heroes)':'к скорости для героев ближнего боя',
  'Damage':'к урону','Armor':'к броне','Selected Attribute':'к выбранному атрибуту','Attack Speed':'к скорости атаки',
  'All Attributes':'ко всем атрибутам','Health Regeneration':'к восстановлению здоровья','Mana Regeneration':'к восстановлению маны',
  'Health':'к здоровью','Projectile Speed':'к скорости снаряда','COOLDOWN':'Перезарядка','Magic Resistance':'к сопротивлению магии',
  'Mana':'к мане','Cast Range':'к дальности применения','Attack Range (Ranged Only)':'к дальности атаки в дальнем бою',
  'Max Health Regen':'к восстановлению от максимального здоровья','Area of Effect':'к радиусу действия',
  'Spell Lifesteal':'к вампиризму заклинаниями','Spell Amplification':'к урону от заклинаний','Mana Regen Amplification':'к усилению восстановления маны',
  'MOVEMENT SLOW':'Замедление','FORCED MOVEMENT REDUCTION':'Сокращение принудительного перемещения',
  'Evasion':'к уклонению','Attack Range (Melee Only)':'к дальности атаки в ближнем бою','Status Resistance':'к сопротивлению эффектам',
  'Health Restoration':'к восстановлению здоровья','Slow Resistance':'к сопротивлению замедлению',
  'Mana Cost/Mana Loss Reduction':'к снижению расхода и потери маны','Cast Speed Bonus':'к скорости применения',
  'Lifesteal':'к вампиризму','Cooldown Reduction':'к сокращению перезарядок',
}
export function localStat(text:string) {
  return text.replace(/[A-Za-z][^:]+/,key=>labels[key] ?? key)
}
export const missingDescriptions: Record<string,string> = {
  holy_locket: 'Активное · Energy Charge\nУсиливает входящее лечение союзника на 15% на 4 сек. и сразу восстанавливает ему 17 здоровья и 15 маны за каждый заряд. Получает заряд раз в 10 секунд и когда видимый противник в радиусе 1200 применяет способность.\n\nПассивное · Holy Blessing\nУсиливает исходящее лечение на 10%.',
  consecrated_wraps: 'Пассивное · Hallowed\nРаз в 4 сек. даёт заряд (до 3). При получении заряда скорость передвижения увеличивается на 15% на 5 сек. При уроне от Рошана или подконтрольного игроку источника расходует все заряды и на 5 сек. создаёт барьер от любого урона. Поглощает по 120 урона за заряд, максимум 360.',
}
