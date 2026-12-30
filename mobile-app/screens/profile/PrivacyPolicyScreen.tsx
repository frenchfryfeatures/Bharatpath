import React, { useRef } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft } from 'phosphor-react-native';
import { router } from 'expo-router';
import { useAuthContext } from '@/context/AuthContext';
import { AppAlert } from '@/components/feedback/AppAlert';
import { CONTACT_EMAIL } from '@/utils/contact';
import { DataRightsSection } from './DataRightsSection';
import { OffersSwitch } from './OffersSwitch';

const sections = [
  { title: 'About this policy', text: 'This policy explains how BharatPath uses information when you create a profile, prepare a resume, search and apply for jobs, learn new skills, practise interviews or use BharatPath Saathi.' },
  { title: 'Information you provide', text: 'We process your account and contact details, profile photo, education, employment history, salary and job preferences, skills, resumes and applications. We also process information you submit through assessments, courses, interviews, support requests and conversations with BharatPath Saathi. Payment providers process payment details; BharatPath uses transaction references and subscription information to manage your access.' },
  { title: 'How we use your information', text: 'We use this information to operate your account, build and review your resume, calculate your Bharatpath Score, recommend opportunities, send applications, provide feedback, manage memberships and show activity such as application updates and profile views. We also use service and security records to investigate problems and protect accounts.' },
  { title: 'Who can see your information', text: 'Employers can see candidate information through the recruitment features available to them. Opening a candidate’s full profile can provide access to their CV and contact details. Employer profile visits appear in Profile views. Applying for a job shares your application with that employer. Linked colleges can access information made available through the college features and your sharing settings.' },
  { title: 'Service providers and automated tools', text: 'We use providers for hosting, authentication, document processing, payments, notifications and AI-assisted features. Information needed to perform a feature may be processed by those providers, including resume content, interview responses or assistant messages. When you build or check your resume, its words go to an AI provider, which can turn what you typed into resume lines and suggest ways to write it better. Review automated suggestions before using them, and avoid entering sensitive information that the feature does not need.' },
  { title: 'AI companies and your permission', text: 'BharatPath uses AI companies to run parts of the service: OpenAI, outside India, and Sarvam AI, in India. When you sign up, you tick a box giving your permission for this, and an account cannot be created without it. We record when you ticked it and which wording you saw, and keep that record after your account is deleted, as proof of your permission. OpenAI receives the words of your resume and profile, to fill in your details, work out your Bharatpath Score, comment on your resume and match you with jobs. It also receives what you type to BharatPath Saathi, an employer’s job posts and what an employer types into AI search, and the words of interview answers, to write questions and feedback. In a video mock interview it receives what the camera recorded, and in an employer’s interview it receives the job description too and writes feedback on the answers for that employer, which is deleted with the recording. Sarvam AI turns the sound of interview answers into text and reads questions aloud. Your resume is sent as you wrote it, contact details included, so it can be sorted into sections; interview questions are written from a copy with your contact details removed. OpenAI says it does not train its models on this data unless a customer opts in, and we have not; it may keep a copy for up to 30 days to check for misuse. AI can get things wrong, so check what it writes. To take your permission back, delete your account or write to us.' },
  { title: 'App permissions and device information', text: 'You can choose whether to allow notifications, access to selected documents or photos, and microphone or camera access for features that need them. You can change these permissions in your device settings. Device and notification registration details help deliver app updates and alerts. Disabling a permission may limit the related feature.' },
  { title: 'Storage, security and retention', text: 'We use access controls and other safeguards to protect information. Keep your login credentials private and sign out on shared devices. Information is retained as needed to provide services, resolve requests and meet applicable record-keeping requirements. Account deletion may not immediately remove records that must be retained for security, payment or other required purposes.' },
  { title: 'Your choices and requests', text: 'You can review and update your profile through the app. The Your data section below lets you request an export or account deletion, check request progress and withdraw a deletion request when that option is available. Signing out or uninstalling the app does not delete your account.' },
  { title: 'Updates and contact', text: `We may update this policy as the app and its services change. Questions about your information or this policy can be sent to ${CONTACT_EMAIL}.` },
];

/** Drawn with its switch, right before Your data (client, 2026-12-23). The switch does what this says. */
const offersClause = { title: 'Notifications and offers', text: 'BharatPath sends you messages that are part of the service: interviews, application updates, employer messages, payments, support and your account. These have no separate switch in BharatPath; you can block all BharatPath alerts in your phone settings. If you agree, we also send job suggestions, career tips, course and interview practice reminders, and offers to your phone, at most two a day, and now and then a reminder about your profile or streak. Agreeing is optional. When you are signed in, you can change your mind at any time with the switch on this page, just above Your data. Reminders about your profile or a course can also appear in your Notifications list. Turning the switch off stops those too.' };

export function PrivacyPolicyScreen({ onBack, showData = false }: { onBack: () => void; showData?: boolean }) {
  const { session } = useAuthContext();
  const scroll = useRef<ScrollView>(null);
  const jumped = useRef(false);
  return <SafeAreaView style={styles.screen} edges={['top']}>
    <View style={styles.header}>
      <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}><ArrowLeft size={22} color="#0A1931" /></Pressable>
      <Text accessibilityRole="header" style={styles.title}>Privacy Policy</Text>
    </View>
    <ScrollView ref={scroll} contentContainerStyle={styles.content}>
      <Text style={styles.date}>Last updated: 30 December 2026</Text>
      {sections.map(section => <View key={section.title} style={styles.section}>
        <Text accessibilityRole="header" style={styles.heading}>{section.title}</Text>
        <Text style={styles.body}>{section.text}</Text>
      </View>)}
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`mailto:${CONTACT_EMAIL}?subject=Privacy`).catch(() => AppAlert.alert('Contact us', `Email ${CONTACT_EMAIL} with your privacy question.`))}><Text style={styles.link}>Contact us about privacy</Text></Pressable>
      <Pressable accessibilityRole="link" onPress={() => router.push('/terms' as any)}><Text style={styles.link}>Read the Terms of use</Text></Pressable>
      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.heading}>{offersClause.title}</Text>
        <Text style={styles.body}>{offersClause.text}</Text>
        {session && <OffersSwitch />}
      </View>
      <View onLayout={event => {
        if (showData && !jumped.current) {
          jumped.current = true;
          const y = event.nativeEvent.layout.y;
          requestAnimationFrame(() => scroll.current?.scrollTo({ y, animated: false }));
        }
      }}>
        {session ? <DataRightsSection /> : <View style={styles.section}><Text accessibilityRole="header" style={styles.heading}>Your data</Text><Text style={styles.body}>Sign in to request a copy of your data, request account deletion or view your existing requests.</Text></View>}
      </View>
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFCF7' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12, gap: 12, borderBottomWidth: 1, borderBottomColor: '#E7E0D4' },
  back: { minWidth: 40, minHeight: 44, justifyContent: 'center' },
  title: { flex: 1, fontFamily: 'GeneralSans-Semibold', fontSize: 24, lineHeight: 30, letterSpacing: -0.3, color: '#0A1931' },
  content: { padding: 20, gap: 24, paddingBottom: 40 },
  date: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 20, color: '#5F6B80' },
  section: { gap: 8 },
  heading: { fontFamily: 'GeneralSans-Semibold', fontSize: 18, lineHeight: 24, color: '#0A1931' },
  body: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 22, color: '#5F6B80' },
  link: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 22, color: '#5F4DB2' },
});
