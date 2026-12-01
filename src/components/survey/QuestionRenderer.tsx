import React, { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import DOMPurify from 'dompurify';
import { Question } from '@/hooks/useSurvey';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import CountryRegionSelect from './CountryRegionSelect';
import { Slider } from '@/components/ui/slider';
import { GripVertical, Mic, Loader2, X, Plus } from 'lucide-react';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useSpeechRecognition, useHasTriedVoiceInput } from '@/hooks/useSpeechRecognition';
import { CAREER_HAPPINESS_MIN_REASON_CHARS, isQuestionAnswered } from './questionValidation';
import { splitHoursCeiling, joinHoursCeiling, sanitizeHours } from './utils/hoursCeiling';
import {
  resolveRoleAchievementTexts,
  applyRoleAchievementEdit,
  applyOtherAchievementEdit,
  getOtherAchievementText,
  type RoleSlot,
} from './utils/roleAchievements';

interface QuestionRendererProps {
  question: Question;
  value: any;
  onChange: (value: any) => void;
  allResponses?: Record<string, any>; // For cross-question access (e.g., career_happiness needs career_history)
  // True once the user has tried to advance with this question still incomplete.
  // Drives the red outline on the offending input so the "why you're blocked"
  // hint has something to point at. Off by default → no red on a pristine question.
  showValidation?: boolean;
  // Toggles the optional "non-negotiable" rider for a question. Written to the
  // sidecar (responses.__non_negotiables), separate from the question's answer.
  onNonNegotiableChange?: (checked: boolean) => void;
  // Free-text location captured when the region picker's "Elsewhere" is chosen.
  // Also a sidecar (responses.__elsewhere_location) — the answer itself must
  // stay one of the region-band strings n8n expects.
  onElsewhereLocationChange?: (value: string) => void;
  // Optional free-text note under a single-select question (config.note_field).
  // Sidecar (responses.__notes[questionId]) so the answer stays a plain choice.
  onNoteChange?: (value: string) => void;
}

// Career history entry type - comprehensive (satisfaction is separate question)
interface CareerHistoryEntry {
  title: string;
  companyName: string;
  companySize: string;
  companyCulture: string;
  sector: string;
  yearsInRole: number | '';
  startMonth: string;
  startYear: number | '';
  endMonth: string;
  endYear: number | '';
  isCurrent: boolean;
  // Slim mode only (encore v2): a few words on what the person did in the role.
  description?: string;
}

// Career happiness entry type (separate question)
// Uses title + companyName as unique key so duplicate titles (e.g. two "Product Manager" roles) stay independent
interface CareerHappinessEntry {
  title: string;
  companyName: string;
  happiness: number;
  reason: string;
}

// Per-company achievement entry
interface CompanyAchievement {
  company: string;
  yearRange: string;
  text: string;
}

// Skills & Achievements entry type
// topSkills preserves the order skills came in from the CV (or user edits).
// topSkillRanks is a parallel array: 0 = unranked, 1/2/3 = the three slots the
// user picked as their top 3. At submission we rebuild a 3-item top_skills
// array from the ranks so n8n keeps its unchanged payload shape.
// languages is rendered as a third section in the same question; payload key is
// kept inside this object so n8n's existing question_id (...11111111111f) stays
// the single source for skills + achievements + languages.
interface SkillsAchievementsEntry {
  topSkills: string[];
  topSkillRanks?: number[];
  certifications: string[];
  achievements: CompanyAchievement[];
  languages?: LanguagesEntry;
}

// Interests/Hobbies entry type
interface InterestsEntry {
  interests: string[];
}

// Languages entry type — `presets` maps preset language name to proficiency value;
// `other` is an optional single non-preset language with its own proficiency.
interface LanguagesEntry {
  presets: Record<string, string>;
  other: { language: string; proficiency: string } | null;
}

// Company size and culture options
// `value` is the SUBMITTED answer: it is written into the career_history
// entry and forwarded to n8n, so it stays English in every language. Only
// labelKey / descriptionKey are display copy, resolved at the render site.
const COMPANY_SIZE_OPTIONS = [
  { value: 'Micro (1-10)', labelKey: 'companySize.micro', descriptionKey: '' },
  { value: 'Small (11-50)', labelKey: 'companySize.small', descriptionKey: '' },
  { value: 'Medium (51-200)', labelKey: 'companySize.medium', descriptionKey: '' },
  { value: 'Large (201-1000)', labelKey: 'companySize.large', descriptionKey: '' },
  { value: 'Enterprise (1000-5000)', labelKey: 'companySize.enterprise', descriptionKey: '' },
  { value: 'Multi National (5000+)', labelKey: 'companySize.multiNational', descriptionKey: '' },
  { value: 'Own Company', labelKey: 'companySize.ownCompany', descriptionKey: 'companySize.ownCompanyDescription' },
];

const COMPANY_CULTURE_OPTIONS = [
  { value: 'Startup / Scale-up', labelKey: 'companyCulture.startup', descriptionKey: 'companyCulture.startupDescription' },
  { value: 'Corporate', labelKey: 'companyCulture.corporate', descriptionKey: 'companyCulture.corporateDescription' },
  { value: 'Mid-Market', labelKey: 'companyCulture.midMarket', descriptionKey: 'companyCulture.midMarketDescription' },
  { value: 'Agency / Consultancy', labelKey: 'companyCulture.agency', descriptionKey: 'companyCulture.agencyDescription' },
  { value: 'Boutique / Niche', labelKey: 'companyCulture.boutique', descriptionKey: 'companyCulture.boutiqueDescription' },
  { value: 'Nonprofit / Social Impact', labelKey: 'companyCulture.nonprofit', descriptionKey: 'companyCulture.nonprofitDescription' },
  { value: 'Public Sector / Gov', labelKey: 'companyCulture.publicSector', descriptionKey: 'companyCulture.publicSectorDescription' },
  { value: 'Solo / Freelance', labelKey: 'companyCulture.solo', descriptionKey: 'companyCulture.soloDescription' },
  { value: 'Small Business Owner (up to 5 FTE)', labelKey: 'companyCulture.smallBusinessOwner', descriptionKey: 'companyCulture.smallBusinessOwnerDescription' },
];

// Textarea that grows with its content (no inner scrollbar). Used for free-text
// achievement fields where users paste bullet lists of varying length.
const AutoResizeTextarea: React.FC<
  React.TextareaHTMLAttributes<HTMLTextAreaElement> & { minHeightPx?: number }
> = ({ minHeightPx = 60, value, onChange, className, ...rest }) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  const resize = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(minHeightPx, el.scrollHeight)}px`;
  };
  useEffect(() => {
    resize();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <textarea
      ref={ref}
      value={value}
      onChange={(e) => {
        onChange?.(e);
        resize();
      }}
      className={className}
      style={{ minHeight: `${minHeightPx}px`, overflow: 'hidden' }}
      {...rest}
    />
  );
};

// Ranking Component — tap to build a ranking. Items start unranked under
// "Tap to add"; tapping one moves it into "Your ranking" with the next number.
// Ranked items can be reordered by dragging the grip (@dnd-kit, works on mouse,
// trackpad and touch) and removed with the × button. The question only counts
// as answered once every item is ranked, so it can't be skipped.

// One ranked (draggable) row.
const SortableRankItem: React.FC<{
  id: string;
  index: number;
  label: React.ReactNode;
  onRemove: () => void;
}> = ({ id, index, label, onRemove }) => {
  const { t } = useTranslation('survey');
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`
        group relative flex items-center p-4 bg-white rounded-lg border-2 transition-shadow
        ${isDragging
          ? 'opacity-80 shadow-lg border-blue-400 z-10'
          : 'border-gray-200 hover:border-gray-300 hover:shadow-md'}
      `}
    >
      <div className="flex items-center justify-center w-8 h-8 bg-background text-white rounded-full font-bold text-sm mr-4 flex-shrink-0">
        {index + 1}
      </div>

      {/* Drag handle — touch-none lets a finger drag the handle to reorder
          instead of scrolling the page. */}
      <button
        type="button"
        aria-label={t('ranking.dragToReorder')}
        className="flex items-center mr-3 text-gray-400 hover:text-gray-600 transition-colors cursor-grab active:cursor-grabbing touch-none"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-5 w-5" />
      </button>

      <div className="flex-1">
        <span className="text-base font-light leading-relaxed">{label}</span>
      </div>

      <button
        type="button"
        onClick={onRemove}
        aria-label={t('ranking.removeFromRanking')}
        title={t('ranking.removeTitle')}
        className="ml-3 flex-shrink-0 text-gray-400 hover:text-red-500 transition-colors"
      >
        <X className="h-5 w-5" />
      </button>
    </div>
  );
};

const ResponsiveRanking: React.FC<{
  question: any;
  value: any;
  onChange: (value: any) => void;
  formatTextWithEmphasis: (text: string) => { __html: string };
  renderChoiceLabel: (choice: string) => React.ReactNode;
}> = ({ question, value, onChange, renderChoiceLabel }) => {
  const { t } = useTranslation('survey');
  const choices: string[] = question.config?.choices || [];

  // The value is the ordered list of ranked items (grows as the user taps).
  // Unranked items are the remaining choices, shown in their original order.
  const ranked: string[] = Array.isArray(value) ? value.filter((v) => choices.includes(v)) : [];
  const unranked: string[] = choices.filter((c) => !ranked.includes(c));

  // Mouse, trackpad and touch all work via PointerSensor; the distance
  // constraint means a tap is never mistaken for a drag. KeyboardSensor adds
  // keyboard reordering for accessibility.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const addToRanking = (item: string) => onChange([...ranked, item]);
  const removeFromRanking = (item: string) => onChange(ranked.filter((x) => x !== item));

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = ranked.indexOf(active.id as string);
    const newIndex = ranked.indexOf(over.id as string);
    if (oldIndex === -1 || newIndex === -1) return;
    onChange(arrayMove(ranked, oldIndex, newIndex));
  };

  return (
    <div className="space-y-5">
      {/* Instructions */}
      <div className="flex items-center gap-2 text-sm text-gray-600 p-3 bg-blue-50 rounded-lg">
        <span>
          <strong>{t('ranking.instructionsBold')}</strong> {t('ranking.instructionsRest')}
        </span>
      </div>

      {/* Your ranking */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-gray-700">{t('ranking.yourRanking')}</span>
          <span className="text-xs text-gray-500">
            {t('ranking.progress', { ranked: ranked.length, total: choices.length })}
          </span>
        </div>

        {ranked.length === 0 ? (
          <div className="p-4 rounded-lg border-2 border-dashed border-gray-300 text-sm text-gray-400 text-center">
            {t('ranking.emptyState')}
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={ranked} strategy={verticalListSortingStrategy}>
              <div className="space-y-2">
                {ranked.map((item, index) => (
                  <SortableRankItem
                    key={item}
                    id={item}
                    index={index}
                    label={renderChoiceLabel(item)}
                    onRemove={() => removeFromRanking(item)}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        )}
      </div>

      {/* Tap to add */}
      {unranked.length > 0 && (
        <div>
          <div className="text-sm font-medium text-gray-700 mb-2">{t('ranking.tapToAdd')}</div>
          <div className="space-y-2">
            {unranked.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => addToRanking(item)}
                className="w-full flex items-center gap-3 p-4 bg-white rounded-lg border-2 border-gray-200 hover:border-atlas-teal hover:bg-atlas-teal/5 text-left transition-colors"
              >
                <span className="flex items-center justify-center w-8 h-8 rounded-full border-2 border-dashed border-gray-300 text-gray-400 flex-shrink-0">
                  <Plus className="h-4 w-4" />
                </span>
                <span className="flex-1 text-base font-light leading-relaxed">{renderChoiceLabel(item)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const QuestionRenderer: React.FC<QuestionRendererProps> = ({
  question,
  value,
  onChange,
  allResponses,
  showValidation,
  onNonNegotiableChange,
  onElsewhereLocationChange,
  onNoteChange,
}) => {
  const { t } = useTranslation('survey');
  const [otherValue, setOtherValue] = useState('');
  const [showOther, setShowOther] = useState(false);
  // Weekly hours ceiling for questions that offer one (config.hours_field).
  // Held locally so a number typed before a choice is picked isn't lost — the
  // stored answer can only carry the suffix once there is a choice to hang it on.
  const [hoursDraft, setHoursDraft] = useState('');

  // Initialize "Other" value from stored response.
  // Array may contain either 'Other: <text>' (filled) or 'other' (sentinel:
  // checked but empty — present so the validator can block Continue).
  React.useEffect(() => {
    // Strip any hours suffix first, otherwise it lands inside the "Other" text.
    const singleChoice = splitHoursCeiling(value).choice;
    if (typeof value === 'string' && singleChoice.startsWith('Other: ')) {
      const extractedValue = singleChoice.replace('Other: ', '');
      setOtherValue(extractedValue);
    } else if (Array.isArray(value)) {
      const otherResponse = value.find((v: string) => typeof v === 'string' && v.startsWith('Other: '));
      if (otherResponse) {
        const extractedValue = otherResponse.replace('Other: ', '');
        setOtherValue(extractedValue);
        setShowOther(true);
      } else if (value.includes('other')) {
        setShowOther(true);
      }
    }
  }, [value]);

  // Rehydrate the hours box when returning to a question that already has one
  // stored (resumed survey, or navigating back through the sections).
  React.useEffect(() => {
    const { hours } = splitHoursCeiling(value);
    if (hours) setHoursDraft(hours);
  }, [value]);

  // Clean stale values that no longer match current choices (e.g. after choice labels are renamed)
  useEffect(() => {
    if (question.type === 'multiple_choice' && question.allow_multiple && Array.isArray(value) && value.length > 0) {
      const validChoices = question.config?.choices || [];
      const cleaned = value.filter((v: string) =>
        v === 'other' || v.startsWith('Other: ') || validChoices.includes(v)
      );
      if (cleaned.length !== value.length) {
        onChange(cleaned);
      }
    }
  }, [question.config?.choices]);

  const handleMultipleChoiceChange = (optionValue: string, checked: boolean) => {
    const currentValues = Array.isArray(value) ? value : [];
    const maxSelections = question.max_selections;
    // Some questions have a mutually-exclusive opt-out (e.g. "None of these"):
    // picking it clears everything else, and picking anything else clears it.
    const exclusiveChoices: string[] = (question.config as any)?.exclusive_choices || [];

    if (checked) {
      if (exclusiveChoices.includes(optionValue)) {
        onChange([optionValue]);
        return;
      }
      const base = currentValues.filter((v: string) => !exclusiveChoices.includes(v));
      if (maxSelections && base.length >= maxSelections) {
        return;
      }
      onChange([...base, optionValue]);
    } else {
      onChange(currentValues.filter((v: string) => v !== optionValue));
    }
  };

  const handleOtherChange = (otherText: string) => {
    setOtherValue(otherText);
    const currentValues = Array.isArray(value) ? value : [];
    const maxSelections = question.max_selections;
    const hasOtherSlot = currentValues.some(
      (v: string) => v === 'other' || v.startsWith('Other: ')
    );

    // Strip both filled and sentinel forms, then re-add whichever is correct.
    const withoutOther = currentValues.filter(
      (v: string) => v !== 'other' && !v.startsWith('Other: ')
    );

    if (otherText) {
      // Adding a brand-new Other: enforce the selection limit.
      if (!hasOtherSlot && maxSelections && withoutOther.length >= maxSelections) {
        return;
      }
      onChange([...withoutOther, `Other: ${otherText}`]);
    } else {
      // Empty text: keep the 'other' sentinel so the validator blocks Continue
      // until the user types at least OTHER_MIN_CHARS chars.
      onChange([...withoutOther, 'other']);
    }
  };

  // Function to format text with emphasis and line breaks (sanitized against XSS)
  const formatTextWithEmphasis = (text: string) => {
    const formattedText = text
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\\n/g, '<br>');
    return { __html: DOMPurify.sanitize(formattedText, { ALLOWED_TAGS: ['strong', 'br', 'em'] }) };
  };

  // Display-only translation of a choice. The English `choice` stays the
  // stored/submitted value; we only swap what the user sees. Falls back to
  // English when no translation exists. See LOCALIZATION_PLAYBOOK.md.
  const displayChoice = (choice: string) => question.choiceLabels?.[choice] ?? choice;

  // Renders a choice label with the bold title on the first line and any
  // trailing "(e.g., ...)" description on its own line below, smaller and
  // muted. Display only — the choice string and stored value never change.
  const renderChoiceLabel = (choice: string) => {
    const shown = displayChoice(choice);
    const match = shown.match(/^\*\*(.+?)\*\*\s*([\s\S]*)$/);
    if (!match) {
      return <span dangerouslySetInnerHTML={formatTextWithEmphasis(shown)} />;
    }
    const [, title, description] = match;
    const trimmedDescription = description.trim();
    return (
      <>
        <span className="font-semibold">{title}</span>
        {trimmedDescription && (
          <span className="block text-sm font-normal text-gray-500 mt-0.5">
            {trimmedDescription}
          </span>
        )}
      </>
    );
  };

  const renderDescription = () => {
    if (!question.config?.description) return null;
    
    return (
      <div 
        className="text-sm text-gray-600 mt-2 mb-4 leading-relaxed"
        dangerouslySetInnerHTML={formatTextWithEmphasis(question.config.description)}
      />
    );
  };

  const getSelectionLimitText = () => {
    const maxSelections = question.max_selections;
    // A required multi-select needs at least one choice even when min_selections
    // isn't set in the database. Default the minimum to 1 so users are told the
    // question is mandatory, instead of the Continue button silently staying off.
    const minSelections = question.min_selections ?? (question.required ? 1 : 0);
    const currentSelections = Array.isArray(value) ? value.length : 0;

    if (!minSelections && !maxSelections) return null;

    let requirement: string;
    if (minSelections && maxSelections) {
      requirement = minSelections === maxSelections
        ? t('selectionLimit.exact', { count: minSelections })
        : t('selectionLimit.between', { min: minSelections, max: maxSelections });
    } else if (minSelections) {
      requirement = minSelections === 1
        ? t('selectionLimit.atLeastOne')
        : t('selectionLimit.atLeast', { count: minSelections });
    } else {
      requirement = t('selectionLimit.upTo', { count: maxSelections });
    }

    const met =
      currentSelections >= minSelections &&
      (!maxSelections || currentSelections <= maxSelections);

    return (
      <div className="mb-4">
        <p className="text-sm text-gray-600">
          {requirement}
          {currentSelections > 0 && (
            <span className={met ? 'text-atlas-teal' : 'text-gray-400'}>
              {' '}
              {t('selectionLimit.selectedCount', { count: currentSelections })}
            </span>
          )}
        </p>
        {/* Reassurance for the "narrow it down" questions (those with a max):
            picking a subset made some early users anxious about getting it
            "right". There are no wrong answers, and it's only one input among
            many, so say so at the moment the pressure shows up. */}
        {maxSelections && (
          <p className="text-xs text-gray-400 mt-1">
            {t('selectionLimit.reassurance')}
          </p>
        )}
      </div>
    );
  };

  const isSelectionLimitReached = () => {
    const maxSelections = question.max_selections;
    const currentSelections = Array.isArray(value) ? value.length : 0;
    return maxSelections && currentSelections >= maxSelections;
  };

  // A required question the user just tried to skip past. Used to outline the
  // answer area in red so it matches the blocked-Continue hint. The red class
  // (`border-red-300`) is also what SurveyForm scrolls to. career_history is
  // excluded here — it already draws its own per-field red inline.
  const showInvalid = !!showValidation && !isQuestionAnswered(question, value);
  const invalidOutline = showInvalid ? 'rounded-lg border border-red-300 p-3' : '';

  switch (question.type) {
    case 'short_text':
      return (
        <div>
          <div 
            className="text-xl font-semibold mb-6"
            dangerouslySetInnerHTML={formatTextWithEmphasis(question.label)}
          />
          {renderDescription()}
          {/* Use a textarea for short_text to allow multiline and more space */}
          <textarea
            value={value || ''}
            onChange={(e) => onChange(e.target.value)}
            placeholder={t('inputs.responsePlaceholder')}
            className="w-full rounded-md border border-gray-300 bg-[#ffffff] text-[#111827] px-3 py-2 text-base leading-relaxed resize-y min-h-[120px]"
            rows={5}
          />
        </div>
      );

    case 'long_text':
      return (
        <LongTextWithVoice
          question={question}
          value={value}
          onChange={onChange}
          formatTextWithEmphasis={formatTextWithEmphasis}
          renderDescription={renderDescription}
        />
      );

    case 'number':
      return (
        <div>
          <div 
            className="text-xl font-semibold mb-6"
            dangerouslySetInnerHTML={formatTextWithEmphasis(question.label)}
          />
          {renderDescription()}
          <Input
            type="number"
            value={value || ''}
            onChange={(e) => onChange(e.target.value ? parseInt(e.target.value) : '')}
            placeholder={t('inputs.numberPlaceholder')}
            className="w-full"
          />
        </div>
      );

    case 'dropdown': {
      // The "region" question stores a cost-of-living band, but self-selecting
      // one confused early users. Detect it (its choices carry the band
      // sentinel) and render a friendly country picker that resolves to the
      // same band string, leaving n8n untouched. Every other dropdown is normal.
      const isRegionBand = question.config?.choices?.includes('Northern and Western Europe');
      return (
        <div>
          <div
            className="text-xl font-semibold mb-6"
            dangerouslySetInnerHTML={formatTextWithEmphasis(question.label)}
          />
          {renderDescription()}
          {isRegionBand ? (
            <CountryRegionSelect
              value={typeof value === 'string' ? value : null}
              onChange={onChange}
              questionId={question.id}
              elsewhereLocation={allResponses?.['__elsewhere_location'] ?? ''}
              onElsewhereLocationChange={onElsewhereLocationChange}
            />
          ) : (
            <Select value={value || ''} onValueChange={onChange}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder={t('inputs.selectOptionPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {question.config?.choices?.map((choice) => (
                  <SelectItem key={choice} value={choice}>
                    <span dangerouslySetInnerHTML={formatTextWithEmphasis(displayChoice(choice))} />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      );
    }

    case 'multiple_choice': {
      // Two-column layout for long lists of short options — 8+ choices, each
      // <=50 chars. Sentence-style option lists stay single-column.
      const mcChoices = question.config?.choices ?? [];
      const useTwoCol = mcChoices.length >= 8 && mcChoices.every((c) => c.length <= 50);
      const mcListClass = useTwoCol ? 'grid grid-cols-1 md:grid-cols-2 gap-2' : 'space-y-2';
      if (!question.allow_multiple) {
        // Questions with config.hours_field fold a weekly hours ceiling into the
        // answer string ("Part-time work (max 24 hours/week)"), so every read of
        // the answer — here and downstream in n8n — has to go through
        // split/join rather than comparing the raw value to a choice.
        const hoursField = question.config?.hours_field;
        const baseValue = hoursField
          ? splitHoursCeiling(value).choice
          : typeof value === 'string'
            ? value
            : '';
        const emit = (choice: string) =>
          onChange(hoursField ? joinHoursCeiling(choice, hoursDraft) : choice);

        // Single selection with enhanced interaction.
        // "Other" stays active once selected even after the value becomes
        // `Other: <text>` — otherwise the text box unmounts on first keystroke.
        const isOtherActive = baseValue === 'other' || baseValue.startsWith('Other: ');
        return (
          <div>
            <div
              className="text-xl font-semibold mb-6"
              dangerouslySetInnerHTML={formatTextWithEmphasis(question.label)}
            />
            {renderDescription()}
            <RadioGroup value={isOtherActive ? 'other' : (baseValue || '')} onValueChange={emit} className={`${mcListClass} ${invalidOutline}`}>
              {question.config?.choices?.map((choice) => {
                const isSelected = baseValue === choice;
                return (
                  <div
                    key={choice}
                    onClick={() => emit(choice)}
                    className={`
                      group relative flex items-center p-4 rounded-lg border cursor-pointer
                      transition-all duration-200 hover:shadow-md
                      ${isSelected 
                        ? 'border-atlas-teal bg-atlas-teal/5 shadow-sm' 
                        : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50'
                      }
                    `}
                  >
                    <RadioGroupItem 
                      value={choice} 
                      id={`radio-${choice}`}
                      className={`
                        transition-all duration-200 flex-shrink-0
                        ${isSelected ? 'border-atlas-teal' : 'border-gray-300 group-hover:border-gray-400'}
                      `}
                    />
                    <Label 
                      htmlFor={`radio-${choice}`} 
                      className={`
                        text-base font-light leading-relaxed cursor-pointer ml-4 flex-1
                        transition-colors duration-200
                        ${isSelected ? 'text-atlas-navy font-medium' : 'text-gray-700 group-hover:text-gray-900'}
                      `}
                    >
                      {renderChoiceLabel(choice)}
                    </Label>
                    {/* Selection indicator */}
                    {isSelected && (
                      <div className="absolute right-4 text-atlas-teal">
                        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                        </svg>
                      </div>
                    )}
                  </div>
                );
              })}
              {question.allow_other && (
                <div
                  onClick={() => emit('other')}
                  className={`
                    group relative flex items-center p-4 rounded-lg border cursor-pointer
                    transition-all duration-200 hover:shadow-md
                    ${useTwoCol ? 'md:col-span-2' : ''}
                    ${isOtherActive
                      ? 'border-atlas-teal bg-atlas-teal/5 shadow-sm' 
                      : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50'
                    }
                  `}
                >
                  <RadioGroupItem 
                    value="other" 
                    id="other"
                    className={`
                      transition-all duration-200 flex-shrink-0
                      ${isOtherActive ? 'border-atlas-teal' : 'border-gray-300 group-hover:border-gray-400'}
                    `}
                  />
                  <Label 
                    htmlFor="other" 
                    className={`
                      text-base font-light leading-relaxed cursor-pointer ml-4 flex-1
                      transition-colors duration-200
                      ${isOtherActive ? 'text-atlas-navy font-medium' : 'text-gray-700 group-hover:text-gray-900'}
                    `}
                  >
                    {t('inputs.otherLabel')}
                  </Label>
                  {isOtherActive && (
                    <div className="absolute right-4 text-atlas-teal">
                      <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                      </svg>
                    </div>
                  )}
                </div>
              )}
            </RadioGroup>
            {question.allow_other && isOtherActive && (
              <div className="mt-4 animate-in slide-in-from-top-2 duration-200">
                <Input
                  value={otherValue}
                  onChange={(e) => {
                    const newValue = e.target.value;
                    setOtherValue(newValue);
                    emit(newValue ? `Other: ${newValue}` : 'other');
                  }}
                  placeholder={t('inputs.otherPlaceholder')}
                  className="w-full bg-gray-50 border-0 focus:ring-0 focus:outline-none px-4 py-3 rounded-md mt-2"
                  autoFocus
                />
              </div>
            )}
            {/* bg-white, not bg-gray-50: index.css remaps .bg-gray-50 to the
                dark teal-navy canvas in dark mode, which swallows the label. */}
            {hoursField && (
              <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3">
                <Label
                  htmlFor={`hours-${question.id}`}
                  className="text-sm font-light leading-relaxed text-gray-700"
                >
                  {hoursField.label}
                </Label>
                <Input
                  id={`hours-${question.id}`}
                  type="text"
                  inputMode="numeric"
                  value={hoursDraft}
                  onChange={(e) => {
                    const next = sanitizeHours(e.target.value);
                    setHoursDraft(next);
                    // Only the base choice can carry the suffix; with nothing
                    // picked yet the draft simply waits until one is.
                    if (baseValue) onChange(joinHoursCeiling(baseValue, next));
                  }}
                  placeholder={hoursField.placeholder || ''}
                  className="w-20 bg-white text-center"
                  aria-label={hoursField.label}
                />
              </div>
            )}
            {question.config?.note_field && (
              <div className="mt-6">
                <Label
                  htmlFor={`note-${question.id}`}
                  className="block mb-2 text-sm font-light leading-relaxed text-gray-700"
                >
                  {question.config.note_field.label}
                </Label>
                {/* bg-white for the same dark-mode reason as the hours box above. */}
                <Textarea
                  id={`note-${question.id}`}
                  value={allResponses?.['__notes']?.[question.id] ?? ''}
                  onChange={(e) => onNoteChange?.(e.target.value.slice(0, 1000))}
                  placeholder={question.config.note_field.placeholder || ''}
                  rows={3}
                  className="w-full bg-white"
                />
              </div>
            )}
            {question.config?.non_negotiable_rider && (
              <div className="mt-4 flex items-start gap-3 rounded-lg border border-atlas-teal/30 bg-atlas-teal/5 px-4 py-3">
                <Checkbox
                  id={`nonneg-${question.id}`}
                  checked={!!allResponses?.['__non_negotiables']?.[question.id]}
                  onCheckedChange={(checked) => onNonNegotiableChange?.(checked === true)}
                  className="mt-0.5 flex-shrink-0"
                />
                <Label
                  htmlFor={`nonneg-${question.id}`}
                  className="text-sm font-light leading-relaxed text-gray-700 cursor-pointer"
                >
                  {question.config.non_negotiable_rider}
                </Label>
              </div>
            )}
          </div>
        );
      } else {
        // Multiple selection with enhanced interaction
        const currentValues = Array.isArray(value) ? value : [];
        return (
          <div>
            <div 
              className="text-xl font-semibold mb-6"
              dangerouslySetInnerHTML={formatTextWithEmphasis(question.label)}
            />
            {renderDescription()}
            {getSelectionLimitText()}
            <div className={`${mcListClass} ${invalidOutline}`}>
              {question.config?.choices?.map((choice) => {
                const isChecked = currentValues.includes(choice);
                
                return (
                  <div 
                    key={choice} 
                    onClick={(e) => {
                      e.preventDefault();
                      handleMultipleChoiceChange(choice, !isChecked);
                    }}
                    className={`
                      group relative flex items-center p-4 rounded-lg border cursor-pointer
                      transition-all duration-200
                      ${isChecked 
                        ? 'border-atlas-teal bg-atlas-teal/5 shadow-sm hover:shadow-md'
                        : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50 hover:shadow-md'
                      }
                    `}
                  >
                    <Checkbox
                      id={choice}
                      checked={isChecked}
                      onCheckedChange={(checked) => handleMultipleChoiceChange(choice, checked as boolean)}
                      className={`
                        transition-all duration-200 flex-shrink-0
                        ${isChecked ? 'border-atlas-teal data-[state=checked]:bg-atlas-teal' : 'border-gray-300 group-hover:border-gray-400'}
                      `}
                    />
                    <Label 
                      htmlFor={choice} 
                      className={`
                        text-base font-light leading-relaxed cursor-pointer ml-4 flex-1
                        transition-colors duration-200
                        ${isChecked
                          ? 'text-atlas-navy font-medium'
                          : 'text-gray-700 group-hover:text-gray-900'
                        }
                      `}
                    >
                      {renderChoiceLabel(choice)}
                    </Label>
                    {/* Selection indicator for checkboxes */}
                    {isChecked && (
                      <div className="absolute right-4 text-atlas-teal">
                        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                        </svg>
                      </div>
                    )}
                  </div>
                );
              })}
              {question.allow_other && (
                <div className={`space-y-2 ${useTwoCol ? 'md:col-span-2' : ''}`}>
                  <div
                    onClick={(e) => {
                      e.preventDefault();
                      const hasOtherSlot = currentValues.some(
                        (v: string) => v === 'other' || v.startsWith('Other: ')
                      );
                      if (!showOther && !hasOtherSlot) {
                        // Block opening Other if selection limit is already reached
                        if (isSelectionLimitReached()) return;
                        setShowOther(true);
                        // Push sentinel immediately so Continue is blocked until
                        // the user types something. Opening Other also clears any
                        // mutually-exclusive opt-out (e.g. "None of these").
                        const exclusiveChoices: string[] = (question.config as any)?.exclusive_choices || [];
                        onChange([...currentValues.filter((v: string) => !exclusiveChoices.includes(v)), 'other']);
                      } else {
                        // Remove the "Other" response (sentinel or filled)
                        setOtherValue('');
                        setShowOther(false);
                        onChange(
                          currentValues.filter(
                            (v: string) => v !== 'other' && !v.startsWith('Other: ')
                          )
                        );
                      }
                    }}
                    className={`
                      group relative flex items-center p-4 rounded-lg border cursor-pointer
                      transition-all duration-200 hover:shadow-md
                      ${(showOther || currentValues.some((v: string) => v.startsWith('Other: ')))
                        ? 'border-atlas-teal bg-atlas-teal/5 shadow-sm'
                        : (!showOther && !currentValues.some((v: string) => v.startsWith('Other: ')) && isSelectionLimitReached())
                          ? 'border-gray-200 bg-gray-50 cursor-not-allowed opacity-60'
                          : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50'
                      }
                    `}
                  >
                    <Checkbox
                      id="other-checkbox"
                      checked={
                        showOther ||
                        currentValues.some(
                          (v: string) => v === 'other' || v.startsWith('Other: ')
                        )
                      }
                      onCheckedChange={(checked) => {
                        const hasOtherSlot = currentValues.some(
                          (v: string) => v === 'other' || v.startsWith('Other: ')
                        );
                        if (checked && !showOther && !hasOtherSlot && isSelectionLimitReached()) {
                          return;
                        }
                        setShowOther(checked as boolean);
                        if (checked) {
                          if (!hasOtherSlot) {
                            // Push sentinel immediately so Continue is blocked
                            // until the user types something.
                            onChange([...currentValues, 'other']);
                          }
                        } else {
                          setOtherValue('');
                          onChange(
                            currentValues.filter(
                              (v: string) => v !== 'other' && !v.startsWith('Other: ')
                            )
                          );
                        }
                      }}
                      className={`
                        transition-all duration-200 flex-shrink-0
                        ${(showOther || currentValues.some((v: string) => v.startsWith('Other: '))) 
                          ? 'border-atlas-teal data-[state=checked]:bg-atlas-teal' 
                          : 'border-gray-300 group-hover:border-gray-400'
                        }
                      `}
                    />
                    <Label 
                      htmlFor="other-checkbox" 
                      className={`
                        text-base font-light leading-relaxed cursor-pointer ml-4 flex-1
                        transition-colors duration-200
                        ${(showOther || currentValues.some((v: string) => v.startsWith('Other: ')))
                          ? 'text-atlas-navy font-medium'
                          : 'text-gray-700 group-hover:text-gray-900'
                        }
                      `}
                    >
                      {t('inputs.otherLabel')}
                    </Label>
                  </div>
                  {(showOther || currentValues.some((v: string) => v.startsWith('Other: '))) && (
                    <div className="animate-in slide-in-from-top-2 duration-200 mt-2">
                      <Input
                        value={otherValue}
                        onChange={(e) => handleOtherChange(e.target.value)}
                        placeholder={t('inputs.otherPlaceholder')}
                        className="w-full bg-gray-50 border-0 focus:ring-0 focus:outline-none px-4 py-3 rounded-md"
                        autoFocus
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      }
    }

    case 'rating':
      const min = question.config?.min || 1;
      const max = question.config?.max || 10;
      const currentValue = value ? [value] : [min];
      
      return (
        <div>
          <div 
            className="text-xl font-semibold mb-6"
            dangerouslySetInnerHTML={formatTextWithEmphasis(question.label)}
          />
          {renderDescription()}
          <div className="space-y-4">
            <div className="px-4">
              <Slider
                value={currentValue}
                onValueChange={(newValue) => onChange(newValue[0])}
                min={min}
                max={max}
                step={1}
                className="w-full"
              />
            </div>
            <div className="flex justify-between text-sm text-gray-600 px-4">
              <span>{min}</span>
              <span className="font-medium text-lg text-atlas-navy">
                {currentValue[0]}
              </span>
              <span>{max}</span>
            </div>
          </div>
        </div>
      );

    case 'ranking':
      return (
        <div>
          <div 
            className="text-xl font-semibold mb-6"
            dangerouslySetInnerHTML={formatTextWithEmphasis(question.label)}
          />
          {renderDescription()}
          
          <div className={invalidOutline}>
            <ResponsiveRanking
              question={question}
              value={value}
              onChange={onChange}
              formatTextWithEmphasis={formatTextWithEmphasis}
              renderChoiceLabel={renderChoiceLabel}
            />
          </div>
        </div>
      );

    case 'career_history':
      // Career history - comprehensive fields (satisfaction is separate question)
      const emptyEntry: CareerHistoryEntry = {
        title: '',
        companyName: '',
        companySize: '',
        companyCulture: '',
        sector: '',
        yearsInRole: '',
        startMonth: '',
        startYear: '',
        endMonth: '',
        endYear: '',
        isCurrent: false
      };

      // Month options. `value` is the SUBMITTED month AND the lookup key for
      // monthToNum / monthToNumber below, so it stays English; only the label
      // the user reads is translated.
      const MONTHS = [
        { value: 'Jan', label: t('months.jan') },
        { value: 'Feb', label: t('months.feb') },
        { value: 'Mar', label: t('months.mar') },
        { value: 'Apr', label: t('months.apr') },
        { value: 'May', label: t('months.may') },
        { value: 'Jun', label: t('months.jun') },
        { value: 'Jul', label: t('months.jul') },
        { value: 'Aug', label: t('months.aug') },
        { value: 'Sep', label: t('months.sep') },
        { value: 'Oct', label: t('months.oct') },
        { value: 'Nov', label: t('months.nov') },
        { value: 'Dec', label: t('months.dec') },
      ];

      // Calculate duration between dates
      const calculateDuration = (entry: CareerHistoryEntry): string => {
        if (!entry.startMonth || !entry.startYear) return '';

        const monthToNum: Record<string, number> = {
          'Jan': 0, 'Feb': 1, 'Mar': 2, 'Apr': 3, 'May': 4, 'Jun': 5,
          'Jul': 6, 'Aug': 7, 'Sep': 8, 'Oct': 9, 'Nov': 10, 'Dec': 11
        };

        const startDate = new Date(Number(entry.startYear), monthToNum[entry.startMonth] || 0);
        let endDate: Date;

        if (entry.isCurrent) {
          endDate = new Date();
        } else if (entry.endMonth && entry.endYear) {
          endDate = new Date(Number(entry.endYear), monthToNum[entry.endMonth] || 0);
        } else {
          return '';
        }

        const totalMonths = (endDate.getFullYear() - startDate.getFullYear()) * 12 +
                           (endDate.getMonth() - startDate.getMonth());

        if (totalMonths < 0) return '';

        const years = Math.floor(totalMonths / 12);
        const months = totalMonths % 12;

        if (years === 0 && months === 0) return t('careerHistory.duration.lessThanMonth');
        if (years === 0) return t('careerHistory.duration.months', { count: months });
        if (months === 0) return t('careerHistory.duration.years', { count: years });
        // Build from the pluralised parts so "1 year, 1 month" reads correctly
        return t('careerHistory.duration.yearsAndMonths', {
          years: t('careerHistory.duration.years', { count: years }),
          months: t('careerHistory.duration.months', { count: months }),
        });
      };

      // Parse value — keep all entries including empty ones the user just added
      // Only strip trailing empty entries from initial prefill (string or padded arrays)
      const careerHistoryValue: CareerHistoryEntry[] = Array.isArray(value)
        ? value
        : [];

      // Helper to convert month name to number for sorting
      const monthToNumber = (month: string): number => {
        const months: Record<string, number> = {
          'Jan': 1, 'Feb': 2, 'Mar': 3, 'Apr': 4, 'May': 5, 'Jun': 6,
          'Jul': 7, 'Aug': 8, 'Sep': 9, 'Oct': 10, 'Nov': 11, 'Dec': 12
        };
        return months[month] || 0;
      };

      // Auto-sort by recency: current roles first, then by end date (desc), then start date (desc)
      const sortByRecency = (entries: CareerHistoryEntry[]): CareerHistoryEntry[] => {
        return [...entries].sort((a, b) => {
          // Empty entries go to the end
          const aEmpty = !a.title;
          const bEmpty = !b.title;
          if (aEmpty && !bEmpty) return 1;
          if (!aEmpty && bEmpty) return -1;
          if (aEmpty && bEmpty) return 0;

          // Current roles come first
          if (a.isCurrent && !b.isCurrent) return -1;
          if (!a.isCurrent && b.isCurrent) return 1;

          // Sort by end date (most recent first)
          const aEndYear = Number(a.endYear || a.startYear || 0);
          const bEndYear = Number(b.endYear || b.startYear || 0);
          if (aEndYear !== bEndYear) return bEndYear - aEndYear;

          const aEndMonth = monthToNumber(a.endMonth || a.startMonth || '');
          const bEndMonth = monthToNumber(b.endMonth || b.startMonth || '');
          if (aEndMonth !== bEndMonth) return bEndMonth - aEndMonth;

          // Then by start date
          const aStartYear = Number(a.startYear || 0);
          const bStartYear = Number(b.startYear || 0);
          if (aStartYear !== bStartYear) return bStartYear - aStartYear;

          return monthToNumber(b.startMonth || '') - monthToNumber(a.startMonth || '');
        });
      };

      const updateCareerHistory = (index: number, field: keyof CareerHistoryEntry, fieldValue: string | number | boolean) => {
        const newHistory = [...careerHistoryValue];
        newHistory[index] = { ...newHistory[index], [field]: fieldValue };

        // If marking as current, clear end month and year
        if (field === 'isCurrent' && fieldValue === true) {
          newHistory[index].endMonth = '';
          newHistory[index].endYear = '';
        }

        onChange(newHistory);
      };

      // Slim mode (config.slim, encore v2): role, organisation, start/end year
      // and a voice-enabled "what you did" box. No months, size, culture or sector.
      const isSlim = (question.config as any)?.slim === true;
      const MAX_ACTIVE_ROLES = isSlim ? Number((question.config as any)?.maxRoles) || 4 : 5;

      const addCareerRow = (position: 'top' | 'bottom' = 'bottom') => {
        // Only allow adding if fewer than 5 active (filled) entries in the top 5
        const activeCount = careerHistoryValue.slice(0, MAX_ACTIVE_ROLES).filter(e => e.title?.trim()).length;
        if (activeCount >= MAX_ACTIVE_ROLES) return;
        const newHistory = [...careerHistoryValue];
        if (position === 'top') {
          newHistory.unshift({ ...emptyEntry });
        } else {
          // Insert at position 5 max (before overflow), or at the end if < 5
          const insertAt = Math.min(newHistory.length, MAX_ACTIVE_ROLES);
          newHistory.splice(insertAt, 0, { ...emptyEntry });
        }
        onChange(newHistory);
      };

      const removeCareerRow = (index: number) => {
        const newHistory = [...careerHistoryValue];
        newHistory.splice(index, 1);
        onChange(newHistory);
      };

      const moveCareerRow = (index: number, direction: 'up' | 'down') => {
        const newHistory = [...careerHistoryValue];
        const targetIndex = direction === 'up' ? index - 1 : index + 1;
        if (targetIndex < 0 || targetIndex >= newHistory.length) return;
        [newHistory[index], newHistory[targetIndex]] = [newHistory[targetIndex], newHistory[index]];
        onChange(newHistory);
      };

      const getRoleLabel = (index: number, entry: CareerHistoryEntry) => {
        const isOverflow = index >= MAX_ACTIVE_ROLES;
        if (isOverflow) {
          const title = entry.title || t('careerHistory.roleLabel', { number: index + 1 });
          return t('careerHistory.roleNotIncluded', { title });
        }
        if (entry.isCurrent) return t('careerHistory.roleLabelCurrent', { number: index + 1 });
        if (index === 0) return t('careerHistory.roleLabelMostRecent');
        return t('careerHistory.roleLabel', { number: index + 1 });
      };

      // Generate year options (current year back to 50 years ago)
      const currentYear = new Date().getFullYear();
      const yearOptions = Array.from({ length: 51 }, (_, i) => currentYear - i);

      // Check if entry is active (has at least a title)
      const isActiveEntry = (entry: CareerHistoryEntry): boolean => {
        return !!(entry.title && entry.title.trim());
      };

      const activeFilledCount = careerHistoryValue.slice(0, MAX_ACTIVE_ROLES).filter(e => e.title?.trim()).length;

      const AddRoleButton = ({ position }: { position: 'top' | 'bottom' }) => (
        <button
          type="button"
          onClick={() => addCareerRow(position)}
          disabled={activeFilledCount >= MAX_ACTIVE_ROLES}
          className="w-full py-3 px-4 border-2 border-dashed border-gray-300 rounded-xl text-sm font-medium text-gray-500 hover:border-atlas-teal hover:text-atlas-teal hover:bg-atlas-teal/5 transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          {t('careerHistory.addRole')}{' '}
          {activeFilledCount >= MAX_ACTIVE_ROLES
            ? t('careerHistory.addRoleMax', { max: MAX_ACTIVE_ROLES })
            : t('careerHistory.addRoleCount', { count: activeFilledCount, max: MAX_ACTIVE_ROLES })}
        </button>
      );

      return (
        <div>
          <div
            className="text-xl font-semibold mb-6"
            dangerouslySetInnerHTML={formatTextWithEmphasis(question.label)}
          />
          {renderDescription()}

          <div className="space-y-4">
            <AddRoleButton position="top" />

            {careerHistoryValue.map((entry, index) => {
              const isActive = isActiveEntry(entry);
              const isOverflow = index >= MAX_ACTIVE_ROLES;

              // Render divider just before first overflow entry
              const showDividerBefore = index === MAX_ACTIVE_ROLES;

              return (
                <React.Fragment key={index}>
                {showDividerBefore && (
                  <div className="flex items-center gap-3 pt-2">
                    <div className="flex-1 border-t border-gray-300" />
                    <span className="text-xs font-medium text-gray-400 uppercase tracking-wider">{t('careerHistory.moveUpToInclude')}</span>
                    <div className="flex-1 border-t border-gray-300" />
                  </div>
                )}
                <div
                  className={`p-5 border-2 rounded-xl shadow-sm transition-all duration-200 ${
                    isOverflow
                      ? 'bg-gray-50 border-gray-200 opacity-50'
                      : isActive
                        ? 'bg-white border-atlas-teal/30'
                        : 'bg-white border-gray-200'
                  }`}
                >
                  {/* Role header with reorder + remove */}
                  <div className="flex justify-between items-center mb-4 pb-3 border-b border-gray-100">
                    <div className="flex items-center gap-2">
                      {/* Reorder arrows */}
                      <div className="flex flex-col -space-y-1 mr-1">
                        <button
                          type="button"
                          onClick={() => moveCareerRow(index, 'up')}
                          disabled={index === 0}
                          className="p-0.5 text-gray-400 hover:text-atlas-teal disabled:opacity-20 disabled:cursor-not-allowed transition-colors"
                          title={t('careerHistory.moveUp')}
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          onClick={() => moveCareerRow(index, 'down')}
                          disabled={index === careerHistoryValue.length - 1}
                          className="p-0.5 text-gray-400 hover:text-atlas-teal disabled:opacity-20 disabled:cursor-not-allowed transition-colors"
                          title={t('careerHistory.moveDown')}
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                          </svg>
                        </button>
                      </div>
                      <span className={`text-base font-semibold ${isOverflow ? 'text-gray-400' : isActive ? 'text-atlas-navy' : 'text-gray-400'}`}>
                        {getRoleLabel(index, entry)}
                      </span>
                      {isActive && !isOverflow && (
                        <div className="text-green-600">
                          <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                          </svg>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeCareerRow(index)}
                      className="text-sm text-gray-400 hover:text-red-500 font-medium transition-colors"
                    >
                      {t('careerHistory.remove')}
                    </button>
                  </div>

                {/* Row 1: Job Title + Company Name */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className={`block text-sm font-medium mb-1 ${isActive ? 'text-gray-700' : 'text-gray-400'}`}>{t('careerHistory.jobTitle')}</label>
                    <Input
                      value={entry.title}
                      onChange={(e) => updateCareerHistory(index, 'title', e.target.value)}
                      placeholder={t('careerHistory.jobTitlePlaceholder')}
                      className={`w-full ${!isActive ? 'placeholder:text-gray-300' : ''} ${isActive && !entry.title?.trim() ? 'border-red-300 focus:border-red-400' : ''}`}
                    />
                  </div>
                  <div>
                    <label className={`block text-sm font-medium mb-1 ${isActive ? 'text-gray-700' : 'text-gray-400'}`}>{t('careerHistory.companyName')}</label>
                    <Input
                      value={entry.companyName}
                      onChange={(e) => updateCareerHistory(index, 'companyName', e.target.value)}
                      placeholder={t('careerHistory.companyNamePlaceholder')}
                      className={`w-full ${!isActive ? 'placeholder:text-gray-300' : ''} ${isActive && !entry.companyName?.trim() ? 'border-red-300 focus:border-red-400' : ''}`}
                    />
                  </div>
                </div>

                {/* Row 2: Company Size + Company Culture */}
                {!isSlim && (<>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className={`block text-sm font-medium mb-1 ${isActive ? 'text-gray-700' : 'text-gray-400'}`}>{t('careerHistory.companySize')}</label>
                    <Select
                      value={entry.companySize || ''}
                      onValueChange={(val) => updateCareerHistory(index, 'companySize', val)}
                      required
                    >
                      <SelectTrigger className={`w-full ${!isActive ? 'text-gray-400' : ''} ${isActive && !entry.companySize ? 'border-red-300 focus:border-red-400' : ''}`}>
                        <SelectValue placeholder={t('careerHistory.companySizePlaceholder')} />
                      </SelectTrigger>
                      <SelectContent>
                        {COMPANY_SIZE_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value} textValue={t(opt.labelKey)}>
                            <div className="flex flex-col text-left">
                              <span>{t(opt.labelKey)}</span>
                              {opt.descriptionKey && (
                                <span className="text-xs text-gray-500">{t(opt.descriptionKey)}</span>
                              )}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className={`block text-sm font-medium mb-1 ${isActive ? 'text-gray-700' : 'text-gray-400'}`}>{t('careerHistory.companyCulture')}</label>
                    <Select
                      value={entry.companyCulture || ''}
                      onValueChange={(val) => updateCareerHistory(index, 'companyCulture', val)}
                      required
                    >
                      <SelectTrigger className={`w-full ${!isActive ? 'text-gray-400' : ''} ${isActive && !entry.companyCulture ? 'border-red-300 focus:border-red-400' : ''}`}>
                        <SelectValue placeholder={t('careerHistory.companyCulturePlaceholder')} />
                      </SelectTrigger>
                      <SelectContent>
                        {COMPANY_CULTURE_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value} textValue={t(opt.labelKey)}>
                            <div className="flex flex-col text-left">
                              <span>{t(opt.labelKey)}</span>
                              <span className="text-xs text-gray-500">{t(opt.descriptionKey)}</span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Row 3: Sector */}
                <div className="mb-4">
                  <label className={`block text-sm font-medium mb-1 ${isActive ? 'text-gray-700' : 'text-gray-400'}`}>{t('careerHistory.sector')}</label>
                  <Input
                    value={entry.sector}
                    onChange={(e) => updateCareerHistory(index, 'sector', e.target.value)}
                    placeholder={t('careerHistory.sectorPlaceholder')}
                    className={`w-full ${!isActive ? 'placeholder:text-gray-300' : ''} ${isActive && !entry.sector?.trim() ? 'border-red-300 focus:border-red-400' : ''}`}
                  />
                </div>
                </>)}

                {/* Row 4: Start (Month + Year) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className={`block text-sm font-medium mb-1 ${isActive ? 'text-gray-700' : 'text-gray-400'}`}>{t('careerHistory.start')}</label>
                    <div className="flex gap-2">
                      {!isSlim && (
                      <Select
                        value={entry.startMonth || ''}
                        onValueChange={(val) => updateCareerHistory(index, 'startMonth', val)}
                      >
                        <SelectTrigger className={`w-full sm:w-24 ${!isActive ? 'text-gray-400' : ''}`}>
                          <SelectValue placeholder={t('careerHistory.monthPlaceholder')} />
                        </SelectTrigger>
                        <SelectContent>
                          {MONTHS.map((month) => (
                            <SelectItem key={month.value} value={month.value}>
                              {month.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      )}
                      <Select
                        value={entry.startYear?.toString() || ''}
                        onValueChange={(val) => updateCareerHistory(index, 'startYear', val ? parseInt(val) : '')}
                      >
                        <SelectTrigger className={`flex-1 ${!isActive ? 'text-gray-400' : ''} ${isActive && !entry.startYear ? 'border-red-300 focus:border-red-400' : ''}`}>
                          <SelectValue placeholder={t('careerHistory.yearPlaceholder')} />
                        </SelectTrigger>
                        <SelectContent>
                          {yearOptions.map((year) => (
                            <SelectItem key={year} value={year.toString()}>
                              {year}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div>
                    <label className={`block text-sm font-medium mb-1 ${isActive ? 'text-gray-700' : 'text-gray-400'}`}>{t('careerHistory.end')}</label>
                    <div className="flex gap-2">
                      {!isSlim && (
                      <Select
                        value={entry.endMonth || ''}
                        onValueChange={(val) => updateCareerHistory(index, 'endMonth', val)}
                        disabled={entry.isCurrent}
                      >
                        <SelectTrigger className={`w-full sm:w-24 ${entry.isCurrent ? 'opacity-50' : ''} ${!isActive ? 'text-gray-400' : ''}`}>
                          <SelectValue
                            placeholder={
                              entry.isCurrent
                                ? t('careerHistory.presentPlaceholder')
                                : t('careerHistory.monthPlaceholder')
                            }
                          />
                        </SelectTrigger>
                        <SelectContent>
                          {MONTHS.map((month) => (
                            <SelectItem key={month.value} value={month.value}>
                              {month.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      )}
                      <Select
                        value={entry.endYear?.toString() || ''}
                        onValueChange={(val) => updateCareerHistory(index, 'endYear', val ? parseInt(val) : '')}
                        disabled={entry.isCurrent}
                      >
                        <SelectTrigger className={`flex-1 ${entry.isCurrent ? 'opacity-50' : ''} ${!isActive ? 'text-gray-400' : ''}`}>
                          <SelectValue placeholder={entry.isCurrent ? '' : t('careerHistory.yearPlaceholder')} />
                        </SelectTrigger>
                        <SelectContent>
                          {yearOptions.map((year) => (
                            <SelectItem key={year} value={year.toString()}>
                              {year}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>

                {/* Slim mode: what you did in this role (type or speak) */}
                {isSlim && (
                  <div className="mb-4">
                    <label className={`block text-sm font-medium mb-1 ${isActive ? 'text-gray-700' : 'text-gray-400'}`}>{t('careerHistory.whatYouDid')}</label>
                    <SentimentReasonTextarea
                      value={entry.description || ''}
                      onChange={(text) => updateCareerHistory(index, 'description', text)}
                      invalid={false}
                      showHint={index === 0}
                      placeholder={t('careerHistory.whatYouDidPlaceholder')}
                    />
                  </div>
                )}

                {/* Row 5: Current role checkbox + Duration */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-3">
                    <Checkbox
                      id={`current-role-${index}`}
                      checked={entry.isCurrent || false}
                      onCheckedChange={(checked) => updateCareerHistory(index, 'isCurrent', checked as boolean)}
                      className="h-5 w-5"
                    />
                    <Label
                      htmlFor={`current-role-${index}`}
                      className={`text-sm font-medium cursor-pointer ${isActive ? 'text-gray-700' : 'text-gray-400'}`}
                    >
                      {t('careerHistory.currentlyWorkHere')}
                    </Label>
                  </div>
                  {calculateDuration(entry) && (
                    <span className={`text-sm italic ${isActive ? 'text-gray-500' : 'text-gray-400'}`}>
                      {calculateDuration(entry)}
                    </span>
                  )}
                </div>
              </div>
              </React.Fragment>
              );
            })}

            <AddRoleButton position="bottom" />

            <p className="text-xs text-gray-500 mt-2 text-center">
              {isSlim
                ? t('careerHistory.footerNoteSlim', { count: MAX_ACTIVE_ROLES })
                : t('careerHistory.footerNote')}
            </p>
          </div>
        </div>
      );

    case 'career_happiness':
      // Career happiness - shows roles from career_history question with happiness slider + optional reason
      const linkedQuestionId = question.config?.linkedQuestionId || '11111111-1111-1111-1111-111111111110';
      // Ensure careerHistoryData is always an array
      const rawCareerData = allResponses?.[linkedQuestionId];
      const careerHistoryData: CareerHistoryEntry[] = Array.isArray(rawCareerData) ? rawCareerData : [];

      // Filter to only show active roles (first 5 with a title)
      const validCareers = careerHistoryData.slice(0, 5).filter(c => c.title && c.title.trim() !== '');

      // Initialize happiness values if not set (ensure array)
      const happinessValue: CareerHappinessEntry[] = Array.isArray(value) ? value : validCareers.map(c => ({
        title: c.title,
        companyName: c.companyName || '',
        happiness: 5,
        reason: ''
      }));

      // Sync happiness entries with career history (in case careers were added/removed)
      // Match by title + companyName so duplicate titles (e.g. "Product Manager" at two companies) stay independent
      const syncedHappiness: CareerHappinessEntry[] = validCareers.map(career => {
        const existing = happinessValue.find(h =>
          h.title === career.title && (h.companyName || '') === (career.companyName || '')
        );
        return existing || { title: career.title, companyName: career.companyName || '', happiness: 5, reason: '' };
      });

      const updateHappiness = (index: number, field: 'happiness' | 'reason', fieldValue: number | string) => {
        const newHappiness = [...syncedHappiness];
        newHappiness[index] = { ...newHappiness[index], [field]: fieldValue };
        onChange(newHappiness);
      };

      if (validCareers.length === 0) {
        return (
          <div>
            <div
              className="text-xl font-semibold mb-6"
              dangerouslySetInnerHTML={formatTextWithEmphasis(question.label)}
            />
            {renderDescription()}
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-amber-800">
              {t('careerHappiness.noHistoryWarning')}
            </div>
          </div>
        );
      }

      return (
        <div>
          <div
            className="text-xl font-semibold mb-6"
            dangerouslySetInnerHTML={formatTextWithEmphasis(question.label)}
          />
          {renderDescription()}

          {/* This free text is load-bearing: WF1 pulls each reason in verbatim
              and mines it for patterns, so a specific line helps far more than
              the score alone. Nudge for substance. */}
          <div className="mb-5 rounded-lg border border-atlas-teal/20 bg-atlas-teal/5 p-3">
            <p className="text-sm text-[#4B6373]">
              {t('careerHappiness.reasonCallout')}
            </p>
          </div>

          <div className="space-y-6">
            {syncedHappiness.map((entry, index) => (
              // Explicit cream surface, not bg-gray-50: the app locks the dark
              // palette on, where `.dark .bg-gray-50` becomes the teal-navy page
              // background (index.css) while the grey label text stays dark —
              // the role labels then sat at a 1.08:1 contrast ratio.
              <div
                key={index}
                className="p-4 border rounded-lg"
                style={{ background: '#F5EFE2', borderColor: 'rgba(201, 182, 144, 0.6)' }}
              >
                <div className="mb-3">
                  <span className="text-sm font-medium text-gray-700">
                    {index === 0
                      ? t('careerHappiness.roleLabelMostRecent')
                      : t('careerHappiness.roleLabel', { number: index + 1 })}
                  </span>
                  <span className="text-sm text-atlas-navy font-semibold">
                    {entry.title}
                    {entry.companyName ? t('careerHappiness.atCompany', { company: entry.companyName }) : ''}
                  </span>
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-xs text-[#4B6373]">{t('careerHappiness.happinessLabel')}</label>
                      <span className="text-lg font-semibold text-atlas-navy">{entry.happiness}</span>
                    </div>
                    <Slider
                      value={[entry.happiness]}
                      onValueChange={(newValue) => updateHappiness(index, 'happiness', newValue[0])}
                      min={1}
                      max={10}
                      step={1}
                      className="w-full"
                    />
                    <div className="flex justify-between text-xs text-[#4B6373] mt-1">
                      <span>{t('careerHappiness.scaleLow')}</span>
                      <span>{t('careerHappiness.scaleHigh')}</span>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs text-atlas-navy font-medium">
                        {t('careerHappiness.whyThisScore')} <span className="text-red-500">*</span>
                      </label>
                      {(() => {
                        const reasonLen = (entry.reason || '').trim().length;
                        const remaining = CAREER_HAPPINESS_MIN_REASON_CHARS - reasonLen;
                        const under = remaining > 0;
                        return (
                          <span className={`text-xs ${under ? 'text-amber-600' : 'text-green-600'}`}>
                            {under ? t('careerHappiness.charsRemaining', { count: remaining }) : '✓'}
                          </span>
                        );
                      })()}
                    </div>
                    <SentimentReasonTextarea
                      value={entry.reason}
                      onChange={(v) => updateHappiness(index, 'reason', v)}
                      invalid={
                        showValidation &&
                        (entry.reason || '').trim().length < CAREER_HAPPINESS_MIN_REASON_CHARS
                      }
                      showHint={index === 0}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      );

    case 'skills_achievements': {
      // Skills, certifications, and achievements - extracted from LinkedIn/resume.
      // The CV provides up to 9 skills; the user just tags three of them as #1/#2/#3.
      // No reordering — display order preserves CV order, ranks are stored separately.
      const MAX_TOP_SKILLS = 3;
      const MAX_TOTAL_SKILLS = 9;
      const emptySkillsAchievements: SkillsAchievementsEntry = {
        topSkills: Array(MAX_TOTAL_SKILLS).fill(''),
        topSkillRanks: Array(MAX_TOTAL_SKILLS).fill(0),
        certifications: ['', '', ''],
        achievements: []
      };

      // Parse value - could be object or needs initialization
      // Handle both camelCase (frontend mapper) and snake_case (n8n direct) field names
      const rawSkills = value?.topSkills || value?.top_skills;
      const rawCerts = value?.certifications;
      const rawAchievements = value?.achievements;

      // Normalize achievements to CompanyAchievement[] format
      // Handles: CompanyAchievement[] (new format), [{text,company,year}] (n8n raw), string (legacy)
      let parsedAchievements: CompanyAchievement[] = [];
      if (Array.isArray(rawAchievements)) {
        if (rawAchievements.length > 0 && typeof rawAchievements[0] === 'object') {
          if ('yearRange' in rawAchievements[0]) {
            // Already in CompanyAchievement[] format (from previous save)
            parsedAchievements = rawAchievements;
          } else {
            // Raw n8n format: [{text, company, year}] — group by company name
            const grouped: Record<string, string[]> = {};
            rawAchievements.filter((a: any) => a?.text).forEach((a: any) => {
              const key = a.company || 'Other';
              if (!grouped[key]) grouped[key] = [];
              grouped[key].push(a.text);
            });
            parsedAchievements = Object.entries(grouped).map(([company, texts]) => ({
              company,
              yearRange: '',
              // Add bullet points when multiple achievements per company
              text: texts.length > 1
                ? texts.map(t => `• ${t}`).join('\n')
                : texts[0] || ''
            }));
          }
        }
      } else if (typeof rawAchievements === 'string' && rawAchievements.trim()) {
        // Legacy single-string format — place in "Other"
        parsedAchievements = [{ company: 'Other', yearRange: '', text: rawAchievements }];
      }

      // Pad topSkills to MAX_TOTAL_SKILLS so every slot renders. Legacy saved values of length 3
      // get padded out to 9 automatically.
      const padArray = (arr: string[] | undefined, length: number): string[] =>
        [...(Array.isArray(arr) ? arr : []), ...Array(length).fill('')].slice(0, length);

      const paddedSkills = value && typeof value === 'object'
        ? padArray(rawSkills, MAX_TOTAL_SKILLS)
        : Array(MAX_TOTAL_SKILLS).fill('');

      // topSkillRanks lives alongside topSkills. If the stored value doesn't have it yet
      // (first visit, or legacy data), default to ranking the first 3 non-empty skills
      // as 1/2/3 — matches the CV's own ordering.
      const rawRanks: any = value?.topSkillRanks;
      let paddedRanks: number[];
      if (Array.isArray(rawRanks) && rawRanks.length === MAX_TOTAL_SKILLS) {
        paddedRanks = rawRanks.map((r: any) => (r === 1 || r === 2 || r === 3 ? r : 0));
      } else {
        paddedRanks = Array(MAX_TOTAL_SKILLS).fill(0);
        let rank = 1;
        for (let i = 0; i < paddedSkills.length && rank <= MAX_TOP_SKILLS; i++) {
          if (paddedSkills[i] && paddedSkills[i].trim()) {
            paddedRanks[i] = rank++;
          }
        }
      }

      // Pull languages sub-object out of the existing value (may be missing).
      const rawLanguages = value?.languages;
      const parsedLanguages: LanguagesEntry =
        rawLanguages && typeof rawLanguages === 'object' && !Array.isArray(rawLanguages)
          ? {
              presets:
                rawLanguages.presets && typeof rawLanguages.presets === 'object'
                  ? rawLanguages.presets
                  : {},
              other:
                rawLanguages.other && typeof rawLanguages.other === 'object'
                  ? {
                      language: rawLanguages.other.language || '',
                      proficiency: rawLanguages.other.proficiency || '',
                    }
                  : null,
            }
          : { presets: {}, other: null };

      const skillsValue: SkillsAchievementsEntry = value && typeof value === 'object'
        ? {
            topSkills: paddedSkills,
            topSkillRanks: paddedRanks,
            certifications: padArray(rawCerts, 3),
            achievements: parsedAchievements,
            languages: parsedLanguages,
          }
        : { ...emptySkillsAchievements, languages: parsedLanguages };

      // Languages config (defaults guard against missing config so UI still renders).
      // `label` is BOTH the English fallback and the lookup key into the
      // DB-supplied question.langLabels.proficiency map, so it stays English.
      // proficiencyLabel() below adds the translated layer.
      const DEFAULT_LANG_PROFICIENCY: Array<{ value: string; label: string }> = [
        { value: 'native', label: 'Native' },
        { value: 'fluent', label: 'Fluent' },
        { value: 'conversational', label: 'Conversational' },
        { value: 'basic', label: 'Basic' },
      ];
      const DEFAULT_LANG_PRESETS = [
        'English', 'Mandarin Chinese', 'Hindi', 'Spanish', 'French', 'Arabic', 'German',
      ];
      const langPresets: string[] = Array.isArray(question.config?.languages_presets)
        ? question.config.languages_presets
        : DEFAULT_LANG_PRESETS;
      const langOtherChoices: string[] = Array.isArray(question.config?.languages_other)
        ? question.config.languages_other
        : [];
      const langProficiencyLevels: Array<{ value: string; label: string }> =
        Array.isArray(question.config?.languages_proficiency_levels) &&
        question.config.languages_proficiency_levels.length > 0
          ? question.config.languages_proficiency_levels
          : DEFAULT_LANG_PROFICIENCY;

      // Proficiency label resolution, in order: the DB translation (keyed by
      // the English label), then our own languages.proficiency.<value> key for
      // the default set, then the English label itself for anything a DB config
      // introduces that we have no key for.
      const proficiencyLabel = (pLevel: { value: string; label: string }) =>
        question.langLabels?.proficiency?.[pLevel.label] ??
        t(`languages.proficiency.${pLevel.value}`, { defaultValue: pLevel.label });

      const languagesValue: LanguagesEntry = skillsValue.languages || { presets: {}, other: null };

      const updateLanguages = (next: LanguagesEntry) => {
        onChange({ ...skillsValue, languages: next });
      };

      const togglePreset = (lang: string, checked: boolean) => {
        const nextPresets = { ...languagesValue.presets };
        if (checked) {
          if (!(lang in nextPresets)) nextPresets[lang] = '';
        } else {
          delete nextPresets[lang];
        }
        updateLanguages({ ...languagesValue, presets: nextPresets });
      };

      const setPresetProficiency = (lang: string, prof: string) => {
        updateLanguages({
          ...languagesValue,
          presets: { ...languagesValue.presets, [lang]: prof },
        });
      };

      const setOtherLanguage = (lang: string) => {
        updateLanguages({
          ...languagesValue,
          other: { language: lang, proficiency: languagesValue.other?.proficiency || '' },
        });
      };

      const setOtherProficiency = (prof: string) => {
        updateLanguages({
          ...languagesValue,
          other: { language: languagesValue.other?.language || '', proficiency: prof },
        });
      };

      const clearOther = () => {
        updateLanguages({ ...languagesValue, other: null });
      };

      const updateSkillsField = (field: 'topSkills' | 'certifications', index: number, newValue: string) => {
        const updated = { ...skillsValue };
        updated[field] = [...updated[field]];
        updated[field][index] = newValue;

        // If the user clears a skill that was ranked, drop its rank too.
        if (field === 'topSkills' && (!newValue || !newValue.trim())) {
          const ranks = [...(skillsValue.topSkillRanks || Array(MAX_TOTAL_SKILLS).fill(0))];
          ranks[index] = 0;
          updated.topSkillRanks = ranks;
        }
        onChange(updated);
      };

      // Toggle a rank (1, 2, or 3) on a skill. If the same button is clicked again,
      // the rank is cleared. Assigning a rank that's already held by another skill
      // steals it from that other skill (so each rank lives on at most one row).
      const toggleSkillRank = (index: number, rank: 1 | 2 | 3) => {
        const current = skillsValue.topSkillRanks || Array(MAX_TOTAL_SKILLS).fill(0);
        const next = [...current];
        if (next[index] === rank) {
          next[index] = 0;
        } else {
          for (let i = 0; i < next.length; i++) {
            if (next[i] === rank) next[i] = 0;
          }
          next[index] = rank;
        }
        onChange({ ...skillsValue, topSkillRanks: next });
      };

      // Achievements are stored as a flat CompanyAchievement[] but shown one box
      // per role. Each box is bound to its role by (company, occurrence-index) so
      // two roles at the SAME company stay independent — editing one no longer
      // rewrites the other. See utils/roleAchievements.ts.
      // SUBMITTED form: this string goes into roleSlots and is serialized into
      // the CompanyAchievement[] answer, so "Present" stays English in every
      // language. careerYearRangeDisplay below is what the user actually reads.
      const careerYearRange = (career: CareerHistoryEntry): string => {
        if (!career.startYear) return '';
        if (career.isCurrent) return `${career.startYear}–Present`;
        if (career.endYear) return `${career.startYear}–${career.endYear}`;
        return `${career.startYear}`;
      };
      const careerYearRangeDisplay = (career: CareerHistoryEntry): string =>
        career.startYear && career.isCurrent
          ? `${career.startYear}–${t('careerHistory.presentYear')}`
          : careerYearRange(career);
      const updateRoleAchievement = (roleSlots: RoleSlot[], roleIndex: number, newText: string) => {
        onChange({
          ...skillsValue,
          achievements: applyRoleAchievementEdit(roleSlots, skillsValue.achievements, roleIndex, newText),
        });
      };
      const updateOtherAchievement = (roleSlots: RoleSlot[], newText: string) => {
        onChange({
          ...skillsValue,
          achievements: applyOtherAchievementEdit(roleSlots, skillsValue.achievements, newText),
        });
      };

      return (
        <div>
          <div
            className="text-xl font-semibold mb-6"
            dangerouslySetInnerHTML={formatTextWithEmphasis(question.label)}
          />
          {renderDescription()}

          <div className="space-y-8">
            {/* Top Skills & Certifications Section */}
            <div className="p-5 border-2 rounded-xl bg-white shadow-sm">
              <h3 className="text-base font-semibold text-atlas-navy mb-4">{t('skills.sectionTitle')}</h3>

              {/* Flat list of all skills pulled from the CV. The user tags any three
                  as #1/#2/#3 — no reordering, no overflow distinction. */}
              <div className="mb-6">
                <label className="block text-sm font-medium text-gray-700 mb-2">{t('skills.topThreeLabel')}</label>
                <p className="text-xs text-gray-500 mb-3">
                  {t('skills.topThreeHint')}
                </p>
                <div className="space-y-2">
                  {Array.from({ length: MAX_TOTAL_SKILLS }).map((_, index) => {
                    const skillText = skillsValue.topSkills[index] || '';
                    const currentRank = skillsValue.topSkillRanks?.[index] || 0;
                    const isRanked = currentRank > 0;
                    const placeholder = index === 0
                      ? t('skills.placeholder1')
                      : index === 1
                        ? t('skills.placeholder2')
                        : index === 2
                          ? t('skills.placeholder3')
                          : t('skills.placeholderAdditional');

                    return (
                      <div
                        key={`skill-${index}`}
                        className={`flex items-center gap-2 rounded-md transition-all duration-150 ${
                          isRanked
                            ? 'bg-atlas-teal/5 border border-atlas-teal/30 p-1.5'
                            : 'border border-transparent p-1.5'
                        }`}
                      >
                        <div className="flex items-center gap-1 flex-shrink-0" role="group" aria-label={t('skills.rankGroupAria', { number: index + 1 })}>
                          {[1, 2, 3].map((rank) => {
                            const isActive = currentRank === rank;
                            return (
                              <button
                                key={rank}
                                type="button"
                                onClick={() => toggleSkillRank(index, rank as 1 | 2 | 3)}
                                disabled={!skillText.trim() && !isActive}
                                aria-pressed={isActive}
                                title={
                                  isActive
                                    ? t('skills.removeRankTitle', { rank })
                                    : t('skills.setRankTitle', { rank })
                                }
                                className={`w-8 h-8 rounded-full text-xs font-semibold transition-all disabled:opacity-30 disabled:cursor-not-allowed ${
                                  isActive
                                    ? 'bg-atlas-teal text-white ring-2 ring-atlas-teal/30'
                                    : 'bg-gray-100 text-gray-500 hover:bg-atlas-teal/10 hover:text-atlas-teal'
                                }`}
                              >
                                {rank}
                              </button>
                            );
                          })}
                        </div>
                        <Input
                          value={skillText}
                          onChange={(e) => updateSkillsField('topSkills', index, e.target.value)}
                          placeholder={placeholder}
                          className="flex-1"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Certifications - 3 fixed fields */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t('skills.certificationsLabel')}</label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {[0, 1, 2].map((index) => (
                    <Input
                      key={`cert-${index}`}
                      value={skillsValue.certifications[index] || ''}
                      onChange={(e) => updateSkillsField('certifications', index, e.target.value)}
                      placeholder={
                        index === 0
                          ? t('skills.certPlaceholder1')
                          : index === 1
                            ? t('skills.certPlaceholder2')
                            : ''
                      }
                      className="w-full"
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Achievements Section — per-company textareas from career history */}
            <div className="p-5 border-2 rounded-xl bg-white shadow-sm">
              <h3 className="text-base font-semibold text-atlas-navy mb-2">{t('achievements.sectionTitle')}</h3>
              <p className="text-sm text-gray-600 mb-4">
                {t('achievements.sectionHint')}
              </p>

              {(() => {
                const careerQuestionId = '11111111-1111-1111-1111-111111111110';
                const rawCareers = allResponses?.[careerQuestionId];
                const careers: CareerHistoryEntry[] = Array.isArray(rawCareers) ? rawCareers : [];
                const filledCareers = careers.filter(c => c.companyName && c.companyName.trim() !== '');

                // One slot per role, in display order. The helper resolves each
                // role's text by (company, occurrence) so same-company roles stay
                // independent, and serialises edits back to CompanyAchievement[].
                const roleSlots: RoleSlot[] = filledCareers.map(c => ({
                  company: c.companyName,
                  yearRange: careerYearRange(c),
                }));
                const roleTexts = resolveRoleAchievementTexts(roleSlots, skillsValue.achievements);
                const otherText = getOtherAchievementText(skillsValue.achievements);

                if (filledCareers.length === 0) {
                  // No career history yet — show a single general textarea
                  return (
                    <div>
                      <p className="text-xs text-gray-400 italic mb-3">
                        {t('achievements.noCareersTip')}
                      </p>
                      <textarea
                        value={otherText}
                        onChange={(e) => updateOtherAchievement(roleSlots, e.target.value)}
                        className="w-full rounded-md border border-gray-300 bg-[#ffffff] text-[#111827] px-3 py-2 text-sm leading-relaxed resize-y min-h-[120px]"
                        rows={4}
                        placeholder={t('achievements.generalPlaceholder')}
                      />
                    </div>
                  );
                }

                // Per-role achievement textareas
                return (
                  <div className="space-y-4">
                    {filledCareers.map((career, idx) => {
                      const yearRange = careerYearRangeDisplay(career);
                      const label = yearRange
                        ? `${career.companyName} (${yearRange})`
                        : career.companyName;

                      return (
                        <div key={`achievement-${idx}-${career.companyName}`}>
                          <div className="flex items-center gap-2 mb-1.5">
                            <div className="w-1 h-4 bg-atlas-teal rounded-full" />
                            <label className="text-sm font-medium text-gray-700">{label}</label>
                          </div>
                          <textarea
                            value={roleTexts[idx]}
                            onChange={(e) => updateRoleAchievement(roleSlots, idx, e.target.value)}
                            className="w-full rounded-md border border-gray-300 bg-[#ffffff] text-[#111827] px-3 py-2 text-sm leading-relaxed resize-y min-h-[80px]"
                            rows={3}
                            placeholder={t('achievements.rolePlaceholder', { company: career.companyName })}
                          />
                        </div>
                      );
                    })}

                    {/* Other / General achievements */}
                    <div>
                      <div className="flex items-center gap-2 mb-1.5">
                        <div className="w-1 h-4 bg-gray-300 rounded-full" />
                        <label className="text-sm font-medium text-gray-500">{t('achievements.otherLabel')}</label>
                      </div>
                      <AutoResizeTextarea
                        value={otherText}
                        onChange={(e) => updateOtherAchievement(roleSlots, e.target.value)}
                        className="w-full rounded-md border border-gray-300 bg-[#ffffff] text-[#111827] px-3 py-2 text-sm leading-relaxed"
                        minHeightPx={60}
                        placeholder={t('achievements.otherPlaceholder')}
                      />
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Languages Section — required, at least one language with proficiency */}
            <div className={`p-5 border-2 rounded-xl bg-white shadow-sm ${showInvalid ? 'border-red-300' : ''}`}>
              <h3 className="text-base font-semibold text-atlas-navy mb-1">
                {t('languages.sectionTitle')} <span className="text-red-500">*</span>
              </h3>
              <p className="text-sm text-gray-600 mb-4">
                {t('languages.sectionHint')}
              </p>

              <div className="space-y-3">
                {langPresets.map((lang) => {
                  const isChecked = lang in languagesValue.presets;
                  const prof = languagesValue.presets[lang] || '';
                  return (
                    <div
                      key={lang}
                      className={`flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-lg border transition-all ${
                        isChecked
                          ? 'border-atlas-teal bg-atlas-teal/5'
                          : 'border-gray-200 bg-white hover:border-gray-300'
                      }`}
                    >
                      <label className="flex items-center gap-3 flex-1 cursor-pointer">
                        <Checkbox
                          checked={isChecked}
                          onCheckedChange={(c) => togglePreset(lang, !!c)}
                        />
                        <span className="text-base font-medium text-gray-800">{question.langLabels?.presets?.[lang] ?? lang}</span>
                      </label>
                      {isChecked && (
                        <Select
                          value={prof}
                          onValueChange={(v) => setPresetProficiency(lang, v)}
                        >
                          <SelectTrigger className="w-full sm:w-48">
                            <SelectValue placeholder={t('languages.proficiencyPlaceholder')} />
                          </SelectTrigger>
                          <SelectContent>
                            {langProficiencyLevels.map((p) => (
                              <SelectItem key={p.value} value={p.value}>
                                {proficiencyLabel(p)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </div>
                  );
                })}

                {/* Other language picker */}
                <div className="p-3 rounded-lg border border-dashed border-gray-300 bg-white">
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-sm font-medium text-gray-700">
                      {t('languages.otherLabel')}
                    </label>
                    {languagesValue.other &&
                      (languagesValue.other.language || languagesValue.other.proficiency) && (
                        <button
                          type="button"
                          onClick={clearOther}
                          className="text-xs text-gray-500 hover:text-red-500"
                        >
                          {t('languages.clear')}
                        </button>
                      )}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <Select
                      value={languagesValue.other?.language || ''}
                      onValueChange={setOtherLanguage}
                    >
                      <SelectTrigger className="flex-1">
                        <SelectValue placeholder={t('languages.choosePlaceholder')} />
                      </SelectTrigger>
                      <SelectContent>
                        {langOtherChoices.map((lang) => (
                          <SelectItem key={lang} value={lang}>
                            {question.langLabels?.other?.[lang] ?? lang}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {languagesValue.other?.language && (
                      <Select
                        value={languagesValue.other?.proficiency || ''}
                        onValueChange={setOtherProficiency}
                      >
                        <SelectTrigger className="w-full sm:w-48">
                          <SelectValue placeholder={t('languages.proficiencyPlaceholder')} />
                        </SelectTrigger>
                        <SelectContent>
                          {langProficiencyLevels.map((p) => (
                            <SelectItem key={p.value} value={p.value}>
                              {proficiencyLabel(p)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    case 'interests_hobbies':
      // Interests/Hobbies - 3 separate input fields with 50 character max
      const emptyInterests: InterestsEntry = {
        interests: ['', '', '']
      };

      // Parse value - could be array, object, or string (legacy)
      let interestsValue: InterestsEntry;
      if (Array.isArray(value)) {
        interestsValue = { interests: [...value, '', '', ''].slice(0, 3) };
      } else if (value && typeof value === 'object' && value.interests) {
        interestsValue = { interests: [...value.interests, '', '', ''].slice(0, 3) };
      } else if (typeof value === 'string' && value) {
        // Legacy: convert comma-separated string to array
        const parsed = value.split(',').map(s => s.trim()).filter(s => s);
        interestsValue = { interests: [...parsed, '', '', ''].slice(0, 3) };
      } else {
        interestsValue = { ...emptyInterests };
      }

      const updateInterest = (index: number, newValue: string) => {
        const updated = [...interestsValue.interests];
        updated[index] = newValue.slice(0, 50); // Enforce 50 char limit
        onChange({ interests: updated });
      };

      return (
        <div>
          <div
            className="text-xl font-semibold mb-6"
            dangerouslySetInnerHTML={formatTextWithEmphasis(question.label)}
          />
          {renderDescription()}

          <div className="space-y-3">
            {[0, 1, 2].map((index) => (
              <div key={`interest-${index}`}>
                <Input
                  value={interestsValue.interests[index] || ''}
                  onChange={(e) => updateInterest(index, e.target.value)}
                  placeholder={
                    index === 0
                      ? t('interests.placeholder1')
                      : index === 1
                        ? t('interests.placeholder2')
                        : t('interests.placeholder3')
                  }
                  maxLength={50}
                  className="w-full"
                />
                <p className="text-xs text-gray-400 mt-1 text-right">
                  {(interestsValue.interests[index] || '').length}/50
                </p>
              </div>
            ))}
          </div>
        </div>
      );

    default:
      return (
        <div>
          <div
            className="text-xl font-semibold mb-6"
            dangerouslySetInnerHTML={formatTextWithEmphasis(question.label)}
          />
          {renderDescription()}
          <p className="text-red-500">{t('errors.unsupportedQuestionType', { type: question.type })}</p>
        </div>
      );
  }
};

// One role's "Why this score?" textarea in the sentiment-log question. Its own
// component (not inlined in the .map() above) so each row can call the voice
// hook — same mic pattern as LongTextWithVoice below, sized for this smaller box.
// One-time "try it" callout that points at a mic button no one has used yet.
// Disappears the instant voice input is used ANYWHERE (useHasTriedVoiceInput
// is global), or once this field already has typed content (the user chose
// to type — no need to keep nudging them here).
const VoiceHintBubble: React.FC<{ className?: string }> = ({ className }) => {
  const { t } = useTranslation('survey');
  return (
    <div className={`absolute z-10 animate-fade-in pointer-events-none ${className ?? ''}`}>
      <div className="relative bg-atlas-teal text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-lg whitespace-nowrap">
        {t('voice.tryItHint')}
        <div className="absolute top-full right-4 w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-t-[6px] border-t-atlas-teal" />
      </div>
    </div>
  );
};

const SentimentReasonTextarea: React.FC<{
  value: string;
  onChange: (value: string) => void;
  invalid: boolean;
  // Only the first role's box shows the "Try it" bubble — three copies of the
  // same nudge in one question would be noise, not help.
  showHint: boolean;
  placeholder?: string;
}> = ({ value, onChange, invalid, showHint, placeholder }) => {
  const { t } = useTranslation('survey');
  const { isListening, isCleaning, isSupported, toggleListening } = useSpeechRecognition({
    onTranscript: onChange,
    existingText: value || '',
    cleanOnStop: true,
  });
  const hasTriedVoice = useHasTriedVoiceInput();
  const untried = isSupported && !hasTriedVoice && !isListening;

  return (
    <div className="relative">
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? t('careerHappiness.reasonPlaceholder')}
        rows={3}
        disabled={isCleaning}
        className={`w-full rounded-md border bg-white px-3 py-2 pr-11 text-sm leading-relaxed placeholder:text-gray-300 resize-y disabled:opacity-70 ${
          invalid ? 'border-red-300 focus:border-red-400' : 'border-gray-300'
        }`}
      />
      {isSupported && (
        <button
          type="button"
          onClick={toggleListening}
          disabled={isCleaning}
          title={isListening ? t('voice.stopRecording') : t('voice.voiceInput')}
          className={`absolute bottom-2 right-2 flex items-center justify-center w-8 h-8 rounded-md transition-colors ${
            isListening
              ? 'text-red-500 bg-red-50 animate-mic-pulse'
              : untried
                ? 'text-atlas-teal bg-atlas-teal/10 animate-mic-hint-pulse'
                : 'text-gray-400 hover:text-atlas-teal hover:bg-atlas-teal/5'
          } ${isCleaning ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          {isCleaning ? <Loader2 size={15} className="animate-spin" /> : <Mic size={15} />}
        </button>
      )}
      {showHint && untried && !value.trim() && (
        <VoiceHintBubble className="bottom-11 right-0" />
      )}
      {isCleaning && (
        <p className="text-xs text-atlas-teal mt-1.5 flex items-center gap-1.5">
          <Loader2 size={12} className="animate-spin" />
          {t('voice.tidyingTranscript')}
        </p>
      )}
    </div>
  );
};

// Separate component for long_text so the voice hook is called unconditionally
const LongTextWithVoice: React.FC<{
  question: Question;
  value: any;
  onChange: (value: any) => void;
  formatTextWithEmphasis: (text: string) => { __html: string };
  renderDescription: () => React.ReactNode;
}> = ({ question, value, onChange, formatTextWithEmphasis, renderDescription }) => {
  const { t } = useTranslation('survey');
  const { isListening, isCleaning, isSupported, toggleListening } = useSpeechRecognition({
    onTranscript: onChange,
    existingText: value || '',
    cleanOnStop: true,
  });
  const hasTriedVoice = useHasTriedVoiceInput();
  const untried = isSupported && !hasTriedVoice && !isListening;

  return (
    <div>
      <div
        className="text-xl font-semibold mb-6"
        dangerouslySetInnerHTML={formatTextWithEmphasis(question.label)}
      />
      {renderDescription()}
      {/* Standing hint (not the one-time bubble): many older users never notice
          the mic icon, so every open question says it plainly. Only shown where
          the browser can dictate (e.g. not Firefox). */}
      {isSupported && (
        <p className="flex items-center gap-1.5 text-sm text-gray-500 mb-2">
          <Mic size={14} className="text-atlas-teal shrink-0" />
          {t('voice.micHint')}
        </p>
      )}
      <div className="relative">
        <textarea
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t('inputs.responsePlaceholder')}
          disabled={isCleaning}
          className="w-full rounded-md border border-gray-300 bg-[#ffffff] text-[#111827] px-3 py-2 pr-12 text-base leading-relaxed resize-y min-h-[350px] disabled:opacity-70"
          rows={10}
          maxLength={question.config?.max_length}
        />
        {isSupported && (
          <button
            type="button"
            onClick={toggleListening}
            disabled={isCleaning}
            title={isListening ? t('voice.stopRecording') : t('voice.voiceInput')}
            className={`absolute bottom-3 right-3 flex items-center justify-center w-9 h-9 rounded-md transition-colors ${
              isListening
                ? 'text-red-500 bg-red-50 animate-mic-pulse'
                : untried
                  ? 'text-atlas-teal bg-atlas-teal/10 animate-mic-hint-pulse'
                  : 'text-gray-400 hover:text-atlas-teal hover:bg-atlas-teal/5'
            } ${isCleaning ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            {isCleaning ? <Loader2 size={18} className="animate-spin" /> : <Mic size={18} />}
          </button>
        )}
        {untried && !(value || '').trim() && (
          <VoiceHintBubble className="bottom-14 right-0" />
        )}
      </div>
      {isCleaning && (
        <p className="text-sm text-atlas-teal mt-2 flex items-center gap-1.5">
          <Loader2 size={14} className="animate-spin" />
          {t('voice.tidyingTranscript')}
        </p>
      )}
      {question.config?.max_length && (
        <p className="text-sm text-gray-500 mt-2">
          {t('inputs.characterCount', { count: (value || '').length, max: question.config.max_length })}
        </p>
      )}
    </div>
  );
};