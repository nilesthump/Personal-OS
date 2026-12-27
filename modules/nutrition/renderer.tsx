import './styles.css';
import { finalGoal } from './goal-input';
import { copyMeal } from './copy-meal';
import { correctMeal } from './correct-meal';
import { nutritionForDay } from './calculations';
import { describeLocalEstimate } from './index';
import { mealQuestion } from './meal-question';
import { useRef, useState, type SubmitEvent } from 'react';
import { Calculator, Flame, LoaderCircle, Plus, Target, Trash2, Utensils } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { estimateBodyTargets, estimateFromFoodReference, parseNutritionEstimate, type NutritionGoals, type NutritionEstimate, type MealRecord, type NutritionData } from './index';
type Profile = { age: string; height: string; weight: string; sex: string; goal: string; activity: string; eligible: boolean };
type Params = {
  todayIso: string; initialDate: string; meals: MealRecord[]; commit: (patch: Partial<NutritionData>) => Promise<void>;
  nutritionGoals: NutritionGoals;
  bodyProfile: Profile; trainingContext?: string; shareTraining?: boolean;
  healthSummary: { nutrition: { targets: NutritionGoals; reason: string }; consumed: NutritionGoals; mealAdvice: string };
  model: string; request?: (prompt: string) => Promise<string>; showNotice: (message: string) => void;
  openAiWithPrompt: (prompt: string) => void; createRecordId: (prefix: 'meal') => string;
};
export function useNutritionDialog(params: Params) {
  const { todayIso, initialDate, meals, healthSummary, request, model, showNotice, createRecordId } = params;
  const [edits, setEdits] = useState<Partial<NutritionData>>({});
  type Field = 'bodyProfile' | 'nutritionGoals';
  type Failure = { message: string; label: string };
  const [failures, setFailures] = useState<Partial<Record<keyof NutritionData, Failure>>>({});
  const pendingFields = useRef<Partial<Record<Field, unknown>>>({});
  function report(key: keyof NutritionData, label: string, error?: unknown) {
    setFailures(last => ({ ...last, [key]: error === undefined ? undefined :
      { label, message: error instanceof Error ? error.message : '保存失败，草稿已保留' } }));
  }
  const queue = useRef(Promise.resolve());
  const editingMeals = useRef(false);
  const bodyProfile = edits.bodyProfile ?? params.bodyProfile;
  const nutritionGoals = edits.nutritionGoals ?? params.nutritionGoals;
  function saveField<K extends 'bodyProfile' | 'nutritionGoals'>(key: K, value: NutritionData[K]) {
    if (pendingFields.current[key] === value) return;
    pendingFields.current[key] = value;
    setEdits(last => ({ ...last, [key]: value }));
    queue.current = queue.current.then(async () => {
      try {
        await params.commit({ [key]: value });
        setEdits(last => {
          if (last[key] !== value) return last;
          const next = { ...last };
          delete next[key];
          return next;
        });
        if (pendingFields.current[key] === value) report(key, '');
      } catch (error) {
        if (pendingFields.current[key] === value) report(key, key === 'bodyProfile' ? '身体资料' : '营养目标', error ?? null);
      } finally {
        if (pendingFields.current[key] === value) delete pendingFields.current[key];
      }
    });
  }
  const setBodyProfile = (value: Profile) => saveField('bodyProfile', value);
  const setNutritionGoals = (value: NutritionGoals) => saveField('nutritionGoals', value);
  type MealChange = { before: MealRecord[]; next: MealRecord[]; added?: () => void };
  const failedMeal = useRef<MealChange | null>(null);
  async function saveMeals(next: MealRecord[], added?: () => void) {
    if (editingMeals.current) return false;
    editingMeals.current = true;
    try {
      await params.commit({ meals: next });
      report('meals', '');
      failedMeal.current = null;
      added?.();
      return true;
    } catch (error) {
      failedMeal.current = { before: meals, next, added };
      report('meals', added ? '新增餐次' : '删除餐次', error ?? null);
      return false;
    } finally { editingMeals.current = false; }
  }
  function retry(key: keyof NutritionData) {
    if (key === 'meals') {
      const change = failedMeal.current;
      if (!change || editingMeals.current) return;
      if (JSON.stringify(meals) !== JSON.stringify(change.before)) {
        showNotice('餐次已变化，请先核对明细再操作');
        return;
      }
      void saveMeals(change.next, change.added);
    } else if (edits[key]) saveField(key, edits[key]);
  }
  const aiReady = Boolean(request);
  const todayMeals = meals.filter(meal => meal.date === todayIso);
  const [mealForm, updateMealForm] = useState({ date: initialDate, meal: '午餐' as MealRecord['meal'], foods: '', protein: '', carbs: '', fat: '', calories: '' });
  const [nutritionBusy, setNutritionBusy] = useState(false);
  const [nutritionEstimateNote, setNutritionEstimateNote] = useState('');
  const [nutritionEstimate, setNutritionEstimate] = useState<NutritionGoals | null>(null);
  const [nutritionBasis, setNutritionBasis] = useState('');
  const estimateRevision = useRef(0);
  function cancelEstimate() {
    estimateRevision.current++;
    setNutritionBusy(false);
    setNutritionEstimateNote('');
  }
  function setMealForm(next: Parameters<typeof updateMealForm>[0]) {
    cancelEstimate();
    updateMealForm(next);
  }
  const selectedMeals = meals.filter(meal => meal.date === mealForm.date);
  const selectedTotal = nutritionForDay(mealForm.date, nutritionGoals, selectedMeals, bodyProfile).consumed;
  const calculateNutritionTarget = () => {
    try {
      const result = estimateBodyTargets(bodyProfile);
      setNutritionEstimate(result.targets);
      setNutritionBasis(result.basis);
    } catch (error) { showNotice(error instanceof Error ? error.message : '无法生成目标'); }
  };
  const dailyNutritionGoals = healthSummary.nutrition.targets;
  const nutritionTotal = healthSummary.consumed;
  const nutritionAdvice = todayMeals.length === 0
    ? '今天还没有饮食记录。先记下第一餐，建议会随记录更新。'
    : nutritionTotal.calories === 0
      ? `今天已记录 ${todayMeals.length} 餐，热量未填写或合计为零。可核对明细并补充营养数据。`
    : nutritionTotal.protein < dailyNutritionGoals.protein * .55 ? '蛋白质进度偏低，下一餐可以优先考虑鸡蛋、奶、豆制品、鱼肉或瘦肉。'
      : nutritionTotal.calories > dailyNutritionGoals.calories ? '今日热量已超过设定目标，之后优先选择清淡、富含蔬菜且少油的食物。'
        : nutritionTotal.fat > dailyNutritionGoals.fat ? '脂肪摄入已接近或超过目标，下一餐可以减少油炸食品和高脂酱料。'
          : '目前三大营养素整体平稳，下一餐继续兼顾蔬菜、优质蛋白和主食即可。';

  const addMeal = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    cancelEstimate();
    if (!mealForm.date || !mealForm.foods.trim()) return;
    const protein = Math.max(0, Number(mealForm.protein) || 0);
    const carbs = Math.max(0, Number(mealForm.carbs) || 0);
    const fat = Math.max(0, Number(mealForm.fat) || 0);
    const calculated = Math.round(protein * 4 + carbs * 4 + fat * 9);
    const calories = Math.max(0, Number(mealForm.calories) || calculated);
    const added = { id: createRecordId('meal'), date: mealForm.date, meal: mealForm.meal, foods: mealForm.foods.trim(), protein, carbs, fat, calories };
    await saveMeals([...meals, added], () => {
      setMealForm(form => form === mealForm ? { ...form, foods: '', protein: '', carbs: '', fat: '', calories: '' } : form);
      setNutritionEstimateNote('');
      showNotice('这一餐已记录');
    });
  };

  const estimateMealNutrition = async () => {
    const foods = mealForm.foods.trim();
    if (!foods || nutritionBusy) { if (!foods) showNotice('请先填写吃了什么和大致份量'); return; }
    const revision = ++estimateRevision.current;
    setNutritionBusy(true);
    setNutritionEstimateNote('');
    try {
      let estimate: NutritionEstimate | null = null;
      let source = '';
      let aiFailure = '';
      if (aiReady) {
        try {
          const prompt = `请估算下面这一餐的总营养。结合常见中国食堂或家常做法，若没写重量则采用常见一人份。只输出 JSON，不要解释，格式必须是 {"calories":数字,"protein":数字,"carbs":数字,"fat":数字}。单位分别为 kcal 和 g。食物：${foods}`;
          estimate = parseNutritionEstimate(await request!(prompt));
          source = `由 ${model} 估算`;
        } catch (error) {
          aiFailure = error instanceof Error ? error.message : 'AI 连接失败';
          estimate = estimateFromFoodReference(foods);
          if (estimate) source = `${aiFailure}；已用本地食物库粗估 · ${describeLocalEstimate(foods)}`;
        }
      } else {
        estimate = estimateFromFoodReference(foods);
        if (estimate) source = `由本地常见食物库估算 · ${describeLocalEstimate(foods)}`;
      }
      if (revision !== estimateRevision.current) return;
      if (!estimate) throw new Error([aiFailure, describeLocalEstimate(foods)].filter(Boolean).join(' · '));
      updateMealForm((form) => ({ ...form, calories: String(estimate.calories), protein: String(estimate.protein), carbs: String(estimate.carbs), fat: String(estimate.fat) }));
      setNutritionEstimateNote(`${source} · 默认份量仅粗估，需核对包装或重量；咖啡按无糖无奶，红豆卷按普通单个、香肠按小条。保存前可手动调整`);
      showNotice('营养数据已自动填入');
    } catch (error) {
      if (revision !== estimateRevision.current) return;
      setNutritionEstimateNote(error instanceof Error ? error.message : '营养估算失败');
      showNotice(error instanceof Error ? error.message : '营养估算失败');
    } finally {
      if (revision === estimateRevision.current) setNutritionBusy(false);
    }
  };

  return { ...params, selectedMeals, selectedTotal, bodyProfile, nutritionGoals, setNutritionGoals, setBodyProfile, saveMeals, failures, retry, todayMeals, dailyNutritionGoals, nutritionTotal, nutritionAdvice, nutritionEstimate, nutritionBasis, setNutritionEstimate, calculateNutritionTarget, mealForm, setMealForm, nutritionBusy, nutritionEstimateNote, setNutritionEstimateNote, addMeal, estimateMealNutrition, aiReady };
}
export function NutritionDialog({ todayIso, selectedMeals, selectedTotal, todayMeals, dailyNutritionGoals, nutritionTotal, nutritionAdvice, nutritionEstimate, nutritionBasis, setNutritionEstimate, calculateNutritionTarget, mealForm, setMealForm, nutritionBusy, nutritionEstimateNote, setNutritionEstimateNote, addMeal, estimateMealNutrition, aiReady, meals, saveMeals, failures, retry, bodyProfile, setBodyProfile, nutritionGoals, setNutritionGoals, openAiWithPrompt, healthSummary, trainingContext = "", shareTraining = false, model, showNotice }: ReturnType<typeof useNutritionDialog>) {
  const [includeTraining, setIncludeTraining] = useState(shareTraining);
  return (<DialogContent className="qishi-dialog meal-dialog">
          {(['meals', 'nutritionGoals', 'bodyProfile'] as const).map(key => {
            const failure = failures[key];
            return failure && <p key={key} role="alert">{failure.label}未保存 · {failure.message}
              <Button variant="outline" onClick={() => retry(key)}>重试{failure.label}</Button>
            </p>;
          })}
          <details className="body-target-panel"><summary>根据身体数据计算每日目标</summary><div className="macro-inputs">{([['年龄（岁）', 'age'], ['身高（cm）', 'height'], ['体重（kg）', 'weight']] as const).map(([label, key]) => <label key={key}>{label}<Input type="number" value={bodyProfile[key]} onChange={(event) => { setBodyProfile({ ...bodyProfile, [key]: event.target.value }); setNutritionEstimate(null); }} /></label>)}</div><div className="macro-inputs"><label>公式生理性别<select value={bodyProfile.sex} onChange={(e) => { setBodyProfile({ ...bodyProfile, sex: e.target.value }); setNutritionEstimate(null); }}><option value="male">男性</option><option value="female">女性</option></select></label><label>活动水平<select value={bodyProfile.activity} onChange={(e) => { setBodyProfile({ ...bodyProfile, activity: e.target.value }); setNutritionEstimate(null); }}><option value="1.2">久坐为主 ×1.2</option><option value="1.375">轻量活动 ×1.375</option><option value="1.55">中等活动 ×1.55</option><option value="1.725">高活动量 ×1.725</option></select></label><label>目标<select value={bodyProfile.goal} onChange={(e) => { setBodyProfile({ ...bodyProfile, goal: e.target.value }); setNutritionEstimate(null); }}><option value="maintain">维持体重</option><option value="lose">温和减脂</option><option value="gain">温和增重</option></select></label></div><label className="body-consent"><input type="checkbox" checked={bodyProfile.eligible} onChange={(e) => { setBodyProfile({ ...bodyProfile, eligible: e.target.checked }); setNutritionEstimate(null); }} />我已满 18 岁，非孕期或哺乳期，且没有需要特殊饮食管理的疾病。</label><p>使用本地 Mifflin–St Jeor 公式估算，不上传身体数据。结果不是测量值或医疗建议，活动系数与营养比例可导致估算误差。</p><Button variant="outline" onClick={calculateNutritionTarget}><Calculator />计算目标预览</Button>{nutritionEstimate && <div className="target-preview"><strong>{nutritionEstimate.calories} kcal / 天</strong><p>蛋白质 {nutritionEstimate.protein}g · 碳水 {nutritionEstimate.carbs}g · 脂肪 {nutritionEstimate.fat}g</p><small>{nutritionBasis}</small><Button onClick={() => { setNutritionGoals(nutritionEstimate); }}>应用此目标</Button></div>}<small>依据：<a href="https://pubmed.ncbi.nlm.nih.gov/2305711/" target="_blank" rel="noreferrer">Mifflin–St Jeor 原始研究</a>。默认比例为应用的可调起点，不是个体化处方。</small></details>
          <DialogHeader><div className="detail-icon meal"><Utensils /></div><DialogTitle>饮食与营养</DialogTitle><DialogDescription>写下食物和大致份量，汐刻会优先调用已配置的 AI，并在离线时使用本地常见食物库估算。</DialogDescription></DialogHeader>
          <section className="nutrition-overview"><div><span><Flame />今日热量</span><strong>{Math.round(nutritionTotal.calories)}<small> / {dailyNutritionGoals.calories} kcal</small></strong><i><b style={{ width: `${Math.min(100, nutritionTotal.calories / dailyNutritionGoals.calories * 100)}%` }} /></i></div><div className="macro-row">{([['蛋白质', 'protein'], ['碳水', 'carbs'], ['脂肪', 'fat']] as const).map(([label, key]) => <span key={key}><small>{label}</small><b>{Math.round(nutritionTotal[key])} / {dailyNutritionGoals[key]}g</b><i><em style={{ width: `${Math.min(100, nutritionTotal[key] / dailyNutritionGoals[key] * 100)}%` }} /></i></span>)}</div></section>
          <div className="nutrition-advice">
            <Target /><p><strong>今日建议 · {todayIso}</strong><span>{nutritionAdvice}</span></p>
            <button onClick={() => openAiWithPrompt(mealQuestion(todayMeals, dailyNutritionGoals, trainingContext, includeTraining))}>问 AI</button>
          </div>
          <div>
            <small>问题草稿将包含今日饮食和每日目标，核对后再发送。</small>
            {trainingContext && <label className="body-consent">
              <input type="checkbox" checked={includeTraining} onChange={event => setIncludeTraining(event.target.checked)} />
              本次附带近 7 天训练摘要（日期、类型、时长及已记录的疲劳程度）
            </label>}
            {includeTraining && trainingContext && <small>{trainingContext}</small>}
          </div>
          {meals.length > 0 && <label>复制历史餐次到 {mealForm.date || '当前日期'}
            <select value="" disabled={nutritionBusy} onChange={event => {
              const source = meals.find(meal => meal.id === event.target.value);
              if (!source) return;
              const next = copyMeal(mealForm, source, () => window.confirm('将替换当前餐次草稿，保留所选日期。确认复制？'));
              if (next === mealForm) return;
              setMealForm(next);
              setNutritionEstimateNote('已复制到草稿，核对后再记录');
            }}>
              <option value="">选择历史餐次…</option>
              {meals.slice().sort((a, b) => b.date.localeCompare(a.date)).map(item =>
                <option key={item.id} value={item.id}>{item.date} · {item.meal} · {item.foods}</option>)}
            </select>
          </label>}
          <form className="meal-form" onSubmit={addMeal}><div className="form-row"><label>日期<Input type="date" value={mealForm.date} onChange={(e) => setMealForm({ ...mealForm, date: e.target.value })} /></label><label>餐次<Select value={mealForm.meal} onValueChange={(value) => setMealForm({ ...mealForm, meal: value as MealRecord['meal'] })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{['早餐', '午餐', '晚餐', '加餐'].map((meal) => <SelectItem key={meal} value={meal}>{meal}</SelectItem>)}</SelectContent></Select></label></div><label>吃了什么<Input value={mealForm.foods} onChange={(e) => { setMealForm({ ...mealForm, foods: e.target.value }); setNutritionEstimateNote(''); }} placeholder="尽量写份量，例如：米饭150g、鸡蛋2个、牛奶250ml" /></label><div className="nutrition-auto"><Button type="button" variant="outline" onClick={() => void estimateMealNutrition()} disabled={nutritionBusy || !mealForm.foods.trim()}>{nutritionBusy ? <LoaderCircle className="spin" /> : <Calculator />}{nutritionBusy ? '正在估算' : aiReady ? 'AI 自动计算' : '本地食物库计算'}</Button><span>{nutritionEstimateNote || (aiReady ? `使用 ${model}，失败时自动切换本地食物库` : '当前使用离线食物库；配置 DeepSeek 后可识别更多菜品')}</span></div><div className="macro-inputs"><label>蛋白质 g<Input type="number" min="0" step="0.1" value={mealForm.protein} onChange={(e) => setMealForm({ ...mealForm, protein: e.target.value })} /></label><label>碳水 g<Input type="number" min="0" step="0.1" value={mealForm.carbs} onChange={(e) => setMealForm({ ...mealForm, carbs: e.target.value })} /></label><label>脂肪 g<Input type="number" min="0" step="0.1" value={mealForm.fat} onChange={(e) => setMealForm({ ...mealForm, fat: e.target.value })} /></label><label>热量 kcal<Input type="number" min="0" step="1" value={mealForm.calories} onChange={(e) => setMealForm({ ...mealForm, calories: e.target.value })} placeholder="自动" /></label></div><Button type="submit"><Plus />记录这一餐</Button></form>
          <p className="health-nutrition-note">{healthSummary.nutrition.reason}。{healthSummary.mealAdvice}</p><details className="nutrition-goals"><summary>调整每日营养目标</summary><div className="macro-inputs">
            {([['热量', 'calories'], ['蛋白质', 'protein'], ['碳水', 'carbs'], ['脂肪', 'fat']] as const).map(([label, key]) =>
              <label key={key}>{label}
                <GoalInput value={nutritionGoals[key]} onCommit={value => setNutritionGoals({ ...nutritionGoals, [key]: value })} />
              </label>)}
          </div><small>输入不小于 1 的数值，回车或离开输入框时保存。空值和无效值会恢复。</small></details>
          <p>饮食明细 · {mealForm.date || '请选择日期'}</p>
          {selectedMeals.length > 0 && <p aria-live="polite">
            所选日合计 · {Math.round(selectedTotal.calories)} kcal · 蛋白质 {selectedTotal.protein.toFixed(1)}g ·
            碳水 {selectedTotal.carbs.toFixed(1)}g · 脂肪 {selectedTotal.fat.toFixed(1)}g
          </p>}
          <div className="meal-list">{selectedMeals.length ? selectedMeals.slice().reverse().map(meal =>
            <MealRow key={meal.id} meal={meal} meals={meals} save={saveMeals} />) : <div className="mini-empty"><Utensils /><p>当天暂无饮食记录</p><small>可使用上方表单补记这一餐。</small></div>}</div>
          <p className="nutrition-note">AI 与本地食物库给出的是近似值，烹饪方式和份量会造成差异；仅用于日常记录，不替代医生或营养师建议。</p>
        </DialogContent>);
}

function MealRow({ meal, meals, save }: {
  meal: MealRecord; meals: MealRecord[]; save: (next: MealRecord[]) => Promise<boolean>;
}) {
  const [initial, setInitial] = useState<MealRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!initial) return <div>
    <span><b>{meal.meal}</b><small>{meal.date}</small></span>
    <p><strong>{meal.foods}</strong><small>{meal.calories} kcal · 蛋白质 {meal.protein}g · 碳水 {meal.carbs}g · 脂肪 {meal.fat}g</small></p>
    <span>
      <Button variant="ghost" onClick={() => { setInitial(meal); setError(''); }}>更正</Button>
      <Button variant="ghost" aria-label={`删除${meal.foods}`} onClick={() => void save(meals.filter(item => item.id !== meal.id))}><Trash2 /></Button>
    </span>
  </div>;
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!initial || busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const next = correctMeal(meals, initial, {
        date: String(data.get('date')), meal: data.get('meal') as MealRecord['meal'], foods: String(data.get('foods')),
        calories: Number(data.get('calories')), protein: Number(data.get('protein')),
        carbs: Number(data.get('carbs')), fat: Number(data.get('fat')),
      });
      if (await save(next)) setInitial(null);
      else setError('餐次未保存，请核对后重试');
    } catch (cause) { setError(cause instanceof Error ? cause.message : '无法更正'); }
    finally { setBusy(false); }
  }
  return <form className="meal-form" onSubmit={submit}>
    <fieldset disabled={busy}>
      <label>日期<Input type="date" required name="date" defaultValue={initial.date} /></label>
      <label>餐次<select name="meal" defaultValue={initial.meal}>
        {['早餐','午餐','晚餐','加餐'].map(name => <option key={name}>{name}</option>)}
      </select></label>
      <label>食物<Input required name="foods" defaultValue={initial.foods} /></label>
      <div className="macro-inputs">{([['热量 kcal', 'calories'], ['蛋白质 g', 'protein'], ['碳水 g', 'carbs'], ['脂肪 g', 'fat']] as const)
        .map(([label, key]) => <label key={key}>{label}<Input type="number" name={key} min="0" step="any" required defaultValue={initial[key]} /></label>)}</div>
      {error && <p role="alert">{error}</p>}
      <Button type="submit">保存更正</Button>
      <Button type="button" variant="ghost" onClick={() => setInitial(null)}>取消</Button>
    </fieldset>
  </form>;
}

function GoalInput({ value, onCommit }: { value: number; onCommit: (amount: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <Input type="number" min="1" step="any" value={draft ?? String(value)}
    onChange={event => setDraft(event.target.value)}
    onKeyDown={event => {
      if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
        event.preventDefault();
        event.currentTarget.blur();
      }
    }}
    onBlur={event => {
      const next = finalGoal(event.currentTarget.value, value);
      setDraft(null);
      if (next !== null) onCommit(next);
    }} />;
}
